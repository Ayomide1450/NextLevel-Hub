import { cookies } from "next/headers";
import type { InterviewSession } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import {
  CANDIDATE_SESSION_COOKIE,
  isInviteUsable,
  resolveCandidateSession,
} from "@/lib/interview-invite";

// The single access check for an interview session, for BOTH kinds of
// interviewee: a signed-in platform User, or an ExternalCandidate a company
// referred who has no account at all (see interview-invite.ts).
//
// This exists as one shared resolver rather than an `if (externalCandidate)`
// branch inside each route because there are five of them — GET /[id],
// /speak, /transcribe, /next, /complete — plus the new video and integrity
// routes, and every one of them previously did the same two lines:
//
//     const userId = await getVerifiedUserId();
//     if (!session || session.userId !== userId) -> 404
//
// Duplicating a two-identity version of that check seven times is how one
// of them eventually ends up missing the ownership half and letting any
// candidate with a valid cookie read somebody else's interview. Routes now
// call this once and get a definitive allow/deny.

export type InterviewActor =
  | { kind: "user"; userId: string }
  | { kind: "candidate"; externalCandidateId: string; inviteId: string };

export type InterviewAccess =
  | { ok: true; session: InterviewSession; actor: InterviewActor }
  | { ok: false; status: 401 | 403 | 404; error: string };

/**
 * Identifies the caller without reference to any particular session.
 * The platform User is checked first: an admin or recruiter testing the
 * flow in the same browser they hold a candidate cookie in should act as
 * themselves, not as the candidate.
 */
export async function resolveInterviewActor(): Promise<InterviewActor | null> {
  const userId = await getVerifiedUserId();
  if (userId) return { kind: "user", userId };

  const jar = await cookies();
  const candidate = await resolveCandidateSession(jar.get(CANDIDATE_SESSION_COOKIE)?.value);
  if (candidate) {
    return {
      kind: "candidate",
      externalCandidateId: candidate.externalCandidateId,
      inviteId: candidate.inviteId,
    };
  }

  return null;
}

/**
 * Resolves the caller AND confirms they own the given interview session.
 *
 * Returns a 404 (not a 403) when the session exists but belongs to someone
 * else, matching what the existing routes already did: an interview id is
 * guessable-adjacent enough that confirming "this id exists but isn't
 * yours" is a free existence oracle for no benefit.
 */
export async function authorizeInterviewSession(sessionId: string): Promise<InterviewAccess> {
  const actor = await resolveInterviewActor();
  if (!actor) return { ok: false, status: 401, error: "Unauthorized" };

  const session = await prisma.interviewSession.findUnique({ where: { id: sessionId } });
  if (!session) return { ok: false, status: 404, error: "Not found" };

  if (actor.kind === "user") {
    // `session.userId` is nullable now, so a null-vs-null comparison would
    // hand every external candidate's session to any signed-in user. The
    // explicit null guard is the whole reason this is written out rather
    // than a one-line equality check.
    if (!session.userId || session.userId !== actor.userId) {
      return { ok: false, status: 404, error: "Not found" };
    }
    return { ok: true, session, actor };
  }

  if (!session.externalCandidateId || session.externalCandidateId !== actor.externalCandidateId) {
    return { ok: false, status: 404, error: "Not found" };
  }

  // A candidate's cookie is scoped to the one invite it was issued for.
  // Without this, a candidate invited twice by two different companies
  // could use the second (live) cookie to re-open and alter the first
  // company's already-submitted interview.
  const invite = await prisma.interviewInvite.findUnique({ where: { id: actor.inviteId } });
  if (!invite || invite.sessionId !== session.id) {
    return { ok: false, status: 404, error: "Not found" };
  }
  if (!isInviteUsable(invite)) {
    return { ok: false, status: 403, error: "This interview link has expired." };
  }

  return { ok: true, session, actor };
}

/**
 * The config object every voice-interview-ai entry point takes, built from
 * a session row. Centralised here because `jobDescription` was added for
 * CUSTOM_FROM_JD and four separate routes were each constructing this
 * literal by hand — one of them would have been missed.
 */
export function interviewConfigFromSession(session: InterviewSession) {
  return {
    type: session.type,
    role: session.role,
    industry: session.industry,
    experienceLevel: session.experienceLevel,
    difficulty: session.difficulty,
    targetQuestions: session.targetQuestions,
    jobDescription: session.jobDescription,
  };
}

/**
 * Rate-limit bucket key for the caller. External candidates have no
 * userId, so the existing `interview-turn:${userId}` keys would collapse
 * every no-account candidate into one shared bucket and let a single busy
 * interview rate-limit everyone else's.
 */
export function actorRateLimitKey(actor: InterviewActor): string {
  return actor.kind === "user" ? actor.userId : `cand:${actor.externalCandidateId}`;
}
