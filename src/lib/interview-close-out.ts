import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendInterviewNotCompletedEmail } from "@/lib/email";
import { recordInviteEvent } from "@/lib/interview-invite-events";
import { resolveCompanySender, brandedCompanyName } from "@/lib/company-sender";

// The single act of closing one candidate out for not completing something,
// shared by all three callers: the automatic interview sweep, the automatic
// assessment sweep (both in interview-auto-close.ts), and the recruiter's own
// manual button (interview-manual-close-out.ts).
//
// It is extracted rather than copied because the three invariants below are
// the whole correctness of the feature, and a fourth caller written from
// memory would get one of them subtly wrong:
//
// 1. **The stage move comes first and is both the idempotency guard and the
//    race guard.** It is a CONDITIONAL updateMany, never an update: if the
//    row no longer matches `stageGuard`, somebody else — a recruiter, or an
//    earlier run — already decided, and they win. A zero count means stop,
//    and crucially means *do not email*.
// 2. **Nothing is reverted because the email failed.** The candidate IS
//    closed; putting the stage back would drop a dead row into a live
//    pipeline. But an unsent closing message is precisely what strands a real
//    person, so it goes on the trail as its own event.
// 3. **The trail records WHO and WHY.** `SYSTEM` for a sweep, `RECRUITER`
//    with a name for a button, so the record can never read as though a
//    recruiter personally rejected a candidate whose interview they never saw
//    — nor as though the cron did something a person chose to do.

/** Stages that already carry a final decision; nothing re-closes these. */
export const TERMINAL_STAGES = ["REJECTED", "ACCEPTED"] as const;

export type CloseOutActor =
  | { type: "SYSTEM" }
  | { type: "RECRUITER"; id: string; name: string };

/** The invite columns a close-out needs. */
export type CloseOutInvite = {
  id: string;
  recruiterId: string;
  candidateName: string;
  candidateEmail: string;
  companyName: string;
  roleTitle: string;
};

export type CloseOutOutcome =
  /** Moved to REJECTED and the candidate was told. */
  | "CLOSED"
  /** Somebody decided first. Nothing was changed and nothing was sent. */
  | "ALREADY_MOVED"
  /** Closed, but the email did not send — they have NOT been told. */
  | "EMAIL_FAILED";

/**
 * Resolves the company sender once per owning recruiter.
 *
 * A batch is normally one company and each lookup is a DB round-trip, so
 * every caller that loops passes the same cache in.
 */
export type SenderCache = Map<string, Awaited<ReturnType<typeof resolveCompanySender>>>;

export async function cachedSender(recruiterId: string, cache: SenderCache) {
  let sender = cache.get(recruiterId);
  if (!sender) {
    sender = await resolveCompanySender(recruiterId);
    cache.set(recruiterId, sender);
  }
  return sender;
}

export async function closeOutInvite({
  invite,
  stageGuard,
  actor,
  reason,
  isAssessment = false,
  now,
  senderCache,
}: {
  invite: CloseOutInvite;
  /**
   * The condition the row must STILL satisfy. The automatic sweeps pass the
   * one stage they own (`{ stage: "INTERVIEW" }` / `{ stage: "ASSESSMENT" }`);
   * the manual button passes `{ stage: { notIn: TERMINAL_STAGES } }`, because
   * a recruiter clicking a named candidate has made a decision and does not
   * need a sweep's caution — but must still not re-close a closed one.
   */
  stageGuard: Prisma.InterviewInviteWhereInput;
  actor: CloseOutActor;
  /** The WHY, written onto the candidate's own timeline. */
  reason: string;
  isAssessment?: boolean;
  now: Date;
  senderCache: SenderCache;
}): Promise<CloseOutOutcome> {
  const moved = await prisma.interviewInvite.updateMany({
    where: { id: invite.id, ...stageGuard },
    data: {
      stage: "REJECTED",
      stageUpdatedAt: now,
      stageUpdatedBy: actor.type === "RECRUITER" ? actor.id : null,
    },
  });
  if (moved.count === 0) return "ALREADY_MOVED";

  const actorFields =
    actor.type === "RECRUITER"
      ? { actorType: "RECRUITER" as const, actorId: actor.id, actorName: actor.name }
      : { actorType: "SYSTEM" as const };

  await recordInviteEvent({
    inviteId: invite.id,
    type: "STAGE_CHANGED",
    ...actorFields,
    message: reason,
  }).catch(() => {});

  const sender = await cachedSender(invite.recruiterId, senderCache);

  const result = await sendInterviewNotCompletedEmail(
    invite.candidateEmail,
    invite.candidateName,
    brandedCompanyName(sender, invite.companyName),
    invite.roleTitle,
    {
      replyToEmail: sender.replyTo,
      companyLogoUrl: sender.logoUrl,
      isAssessment,
      inviteId: invite.id,
    }
  );

  // A DUPLICATE is not a failure: the provider already has this exact closing
  // message for this invite, so the candidate HAS been told. Reporting it as
  // a failure is the mistake the reminder feature already made once.
  if (!result.success && result.outcome !== "DUPLICATE") {
    await recordInviteEvent({
      inviteId: invite.id,
      ...actorFields,
      type: "REMINDER_FAILED",
      message: `Closed as not completed, but the email to ${invite.candidateEmail} did not send — they have not been told.`,
    }).catch(() => {});
    return "EMAIL_FAILED";
  }

  return "CLOSED";
}
