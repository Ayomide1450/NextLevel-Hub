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
 * Reads the no-account candidate's cookie, if there is one. Says nothing
 * about which session they may touch — that's authorizeInterviewSession's
 * job.
 */
async function resolveCandidateActor(): Promise<InterviewActor | null> {
  const jar = await cookies();
  const candidate = await resolveCandidateSession(jar.get(CANDIDATE_SESSION_COOKIE)?.value);
  if (!candidate) return null;
  return {
    kind: "candidate",
    externalCandidateId: candidate.externalCandidateId,
    inviteId: candidate.inviteId,
  };
}

/**
 * Resolves the caller AND confirms they own the given interview session.
 *
 * Which identity is checked is decided by **what the session is**, not by
 * which identity happens to be present in the browser. That ordering is
 * load-bearing, and getting it backwards was a real bug: an earlier version
 * resolved the caller first, preferring a signed-in platform User over the
 * candidate cookie. So anyone holding a live session cookie for this app —
 * most obviously the recruiter testing their own invite link in the browser
 * they're already logged into — was identified as a User, failed the
 * ownership check against a session whose userId is null, and got a flat
 * "Not found" immediately after entering a perfectly valid access code.
 *
 * Branching on the session instead means there is no precedence to get
 * wrong, and it is strictly tighter than the old code in both directions: a
 * candidate's session can only ever be opened with the matching candidate
 * cookie, and a User's session only with the matching user id. Holding one
 * kind of credential never helps you reach the other kind's interview.
 *
 * Returns a 404 (not a 403) when the session exists but belongs to someone
 * else, matching what the existing routes already did: an interview id is
 * guessable-adjacent enough that confirming "this id exists but isn't
 * yours" is a free existence oracle for no benefit.
 */
export async function authorizeInterviewSession(
  sessionId: string,
  options: { forDeletion?: boolean; forRead?: boolean } = {}
): Promise<InterviewAccess> {
  const session = await prisma.interviewSession.findUnique({ where: { id: sessionId } });
  if (!session) return { ok: false, status: 404, error: "Not found" };
  if (session.status === "DELETED") return { ok: false, status: 404, error: "Not found" };

  // A company-referred interview: the candidate cookie is the only thing
  // that can open it, regardless of who else might be signed in here.
  if (session.externalCandidateId) {
    const actor = await resolveCandidateActor();
    if (!actor || actor.kind !== "candidate") return { ok: false, status: 401, error: "Unauthorized" };
    if (actor.externalCandidateId !== session.externalCandidateId) {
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
    // A completed interview is no longer sit-able, but its own candidate
    // still needs to read it: that GET is what renders the "finished"
    // screen and the withdraw button after a refresh. Only the read and
    // delete callers opt in here; every mutating route keeps the strict
    // check, so this does not reopen a finished interview for more turns.
    const allowsCompleted = options.forDeletion === true || options.forRead === true;
    const canUseInvite = isInviteUsable(invite) || (allowsCompleted && invite.status === "COMPLETED");
    if (!canUseInvite) {
      return { ok: false, status: 403, error: "This interview link has expired." };
    }

    return { ok: true, session, actor };
  }

  // Self-practice or a recruiter-requested screening — belongs to a real
  // platform User.
  if (session.userId) {
    const userId = await getVerifiedUserId();
    if (!userId) return { ok: false, status: 401, error: "Unauthorized" };
    if (userId !== session.userId) return { ok: false, status: 404, error: "Not found" };
    return { ok: true, session, actor: { kind: "user", userId } };
  }

  // Neither owner column set. Exactly one is always populated at creation
  // (see InterviewSession in schema.prisma), so this is an unreachable
  // data-integrity case rather than a real access decision — refuse rather
  // than fall through to anything permissive.
  return { ok: false, status: 404, error: "Not found" };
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
