import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/error-log";
import { LIVE_INVITE_SCOPE } from "@/lib/interview-invite-scope";
import {
  closeOutInvite,
  TERMINAL_STAGES,
  type SenderCache,
  type CloseOutActor,
} from "@/lib/interview-close-out";

// The recruiter-triggered version of interview-auto-close.ts — the same
// close-out, decided by a person instead of a clock. Exactly the relationship
// interview-invite-manual-reminders.ts has to the automatic reminder sweep.
//
// It exists because the automatic sweep is a safety net, not a workflow. It
// waits 48 hours past expiry and clears 25 per run, which is right for
// something nobody is watching and useless to a recruiter closing a role
// today who is looking at nine people who never turned up.
//
// **Three rules differ from the automatic sweep, and all three are because a
// person is choosing.**
//
// 1. **No grace period.** The 48-hour wait exists so the sweep cannot close
//    somebody out from under the recruiter's own Resend. A recruiter clicking
//    the button IS the recruiter, so there is nobody to protect them from.
//    Expired is enough.
//
// 2. **Batch stays cautious; the individual button does not.** "Close out
//    expired" only touches invites still at stage INTERVIEW — a bulk action
//    must never silently reject somebody who was shortlisted, and the
//    recruiter has not read nine names. Closing out ONE named candidate is a
//    decision about that person, so it is allowed from any stage except an
//    already-final one.
//
// 3. **Never completed, in both.** `COMPLETED` is excluded from both paths:
//    they did the interview, so whatever the recruiter decides about them is
//    an ordinary rejection with the ordinary email, not this one. This button
//    sends a message that says "we did not receive a completed submission",
//    and sending that to somebody who completed theirs is a lie told to a
//    real person. That is the one thing here with no recovery.

/** Statuses that mean "did not complete it". */
const NOT_COMPLETED_STATUSES = ["PENDING", "STARTED"];

/** Same per-invocation send budget as every other batched email path. */
const MAX_PER_REQUEST = 25;

export type ManualCloseOutResult = {
  /** Matched the rules and the recruiter's visibility. */
  considered: number;
  /** Moved to Rejected and told. */
  closed: number;
  /** Closed, but the email did not send — they have NOT been told. */
  emailFailed: number;
  /** Somebody decided first; untouched and not emailed. */
  alreadyMoved: number;
  failed: number;
};

/**
 * The query behind both the count and the batch, so the number the recruiter
 * is asked to confirm is produced by the same rules that then act — a preview
 * that can disagree with the action is worse than no preview.
 */
function expiredCloseableWhere(visibleRecruiterIds: string[], now: Date) {
  return {
    recruiterId: { in: visibleRecruiterIds },
    status: { in: NOT_COMPLETED_STATUSES },
    expiresAt: { lt: now },
    // Only candidates nobody has decided about — see rule 2.
    stage: "INTERVIEW",
    // The same scope the recruiter's list renders. If they cannot see a
    // candidate, nothing may email that candidate on their behalf.
    ...LIVE_INVITE_SCOPE,
  };
}

/** How many candidates "Close out expired" would act on right now. */
export async function countExpiredCloseable(
  visibleRecruiterIds: string[],
  now: Date = new Date()
): Promise<number> {
  return prisma.interviewInvite.count({ where: expiredCloseableWhere(visibleRecruiterIds, now) });
}

export async function closeOutExpiredInvites(
  visibleRecruiterIds: string[],
  actor: { id: string; name: string },
  now: Date = new Date()
): Promise<ManualCloseOutResult> {
  const stale = await prisma.interviewInvite.findMany({
    where: expiredCloseableWhere(visibleRecruiterIds, now),
    orderBy: { expiresAt: "asc" }, // longest-expired first
    take: MAX_PER_REQUEST,
    select: {
      id: true,
      recruiterId: true,
      candidateName: true,
      candidateEmail: true,
      companyName: true,
      roleTitle: true,
      status: true,
    },
  });

  const closeOutActor: CloseOutActor = { type: "RECRUITER", id: actor.id, name: actor.name };
  const senderCache: SenderCache = new Map();

  let closed = 0;
  let emailFailed = 0;
  let alreadyMoved = 0;
  let failed = 0;

  for (const invite of stale) {
    try {
      const outcome = await closeOutInvite({
        invite,
        stageGuard: { stage: "INTERVIEW" },
        actor: closeOutActor,
        reason: manualReason(actor.name, invite.candidateName, invite.status),
        now,
        senderCache,
      });

      if (outcome === "ALREADY_MOVED") {
        alreadyMoved++;
        continue;
      }
      closed++;
      if (outcome === "EMAIL_FAILED") emailFailed++;
    } catch (err) {
      failed++;
      logError("interview-manual-close-out", err);
    }
  }

  return { considered: stale.length, closed, emailFailed, alreadyMoved, failed };
}

export type SingleCloseOutResult =
  | { ok: true; outcome: "CLOSED" | "EMAIL_FAILED"; candidateName: string }
  | { ok: false; reason: "NOT_FOUND" | "COMPLETED" | "REVOKED" | "NOT_EXPIRED" | "ALREADY_DECIDED" };

/**
 * Closes out one named candidate.
 *
 * Every refusal below is a distinct `reason` rather than a shared "can't do
 * that", because each one has a different correct next action for the
 * recruiter: a completed interview wants the ordinary rejection with its
 * ordinary email, a live invite wants either patience or Revoke, and an
 * already-decided one wants nothing at all.
 */
export async function closeOutOneInvite(
  inviteId: string,
  visibleRecruiterIds: string[],
  actor: { id: string; name: string },
  now: Date = new Date()
): Promise<SingleCloseOutResult> {
  const invite = await prisma.interviewInvite.findFirst({
    where: {
      id: inviteId,
      recruiterId: { in: visibleRecruiterIds },
      ...LIVE_INVITE_SCOPE,
    },
    select: {
      id: true,
      recruiterId: true,
      candidateName: true,
      candidateEmail: true,
      companyName: true,
      roleTitle: true,
      status: true,
      stage: true,
      expiresAt: true,
    },
  });

  if (!invite) return { ok: false, reason: "NOT_FOUND" };
  if (invite.status === "COMPLETED") return { ok: false, reason: "COMPLETED" };
  // A revoked invite was switched off by the recruiter, which is a different
  // thing from a candidate who didn't turn up — telling them their window
  // closed without a submission would blame them for our own withdrawal.
  if (invite.status === "REVOKED") return { ok: false, reason: "REVOKED" };
  if (!NOT_COMPLETED_STATUSES.includes(invite.status)) return { ok: false, reason: "COMPLETED" };
  // A live invite is not a non-completion yet — they still have time. Closing
  // one out would tell somebody their window closed while their link works.
  if (invite.expiresAt > now) return { ok: false, reason: "NOT_EXPIRED" };
  if ((TERMINAL_STAGES as readonly string[]).includes(invite.stage)) {
    return { ok: false, reason: "ALREADY_DECIDED" };
  }

  const outcome = await closeOutInvite({
    invite,
    // Any stage but a final one — see rule 2. Still conditional, so a
    // double-click or a concurrent decision cannot close somebody twice.
    stageGuard: { stage: { notIn: [...TERMINAL_STAGES] } },
    actor: { type: "RECRUITER", id: actor.id, name: actor.name },
    reason: manualReason(actor.name, invite.candidateName, invite.status),
    now,
    senderCache: new Map(),
  });

  if (outcome === "ALREADY_MOVED") return { ok: false, reason: "ALREADY_DECIDED" };
  return { ok: true, outcome, candidateName: invite.candidateName };
}

/**
 * actorType is RECRUITER and the name is in the sentence, so the trail
 * distinguishes "the cron closed them" from "Sarah closed them" — the whole
 * reason the event log exists.
 */
function manualReason(actorName: string, candidateName: string, status: string): string {
  return status === "STARTED"
    ? `${actorName} closed ${candidateName} out — they started the interview but did not finish it before the window closed`
    : `${actorName} closed ${candidateName} out — they did not start the interview before the window closed`;
}
