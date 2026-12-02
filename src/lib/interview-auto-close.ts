import { prisma } from "@/lib/prisma";
import { sendInterviewNotCompletedEmail } from "@/lib/email";
import { recordInviteEvent } from "@/lib/interview-invite-events";
import { logError } from "@/lib/error-log";
import { resolveCompanySender } from "@/lib/company-sender";
import { LIVE_INVITE_SCOPE } from "@/lib/interview-invite-scope";

// Closes out candidates whose interview — or assessment, see
// autoCloseUnfinishedAssessments at the bottom — window passed without them
// finishing, moves them to REJECTED, and tells them.
//
// Why this exists: until now an unfinished interview just sat there. The
// candidate was never told anything — they were left waiting on a reply that
// was never coming — and the recruiter's pipeline silently filled with rows
// that looked live and weren't.
//
// Three things govern the design.
//
// 1. **A grace period, not "the moment it expires."** A recruiter who
//    notices an expiry the next morning and hits Resend must win that race.
//    Auto-rejecting at expiry + 0 would close candidates out from under the
//    recruiter's own recovery action — and the reminder flow now explicitly
//    tells them to Resend expired invites, so the two features would fight.
//
// 2. **Never touch a candidate anyone has already decided about.** Only
//    rows still sitting at the default stage are swept. If a recruiter
//    shortlisted them, sent an assessment, or made an offer, their judgment
//    outranks a deadline — and an interview is not the only thing a decision
//    can be based on.
//
// 3. **Rejected here means "not completed", not "assessed and declined".**
//    The email is a separate template for that reason; see
//    sendInterviewNotCompletedEmail. The stage is REJECTED because that is
//    where the pipeline puts a closed candidate, but the event trail records
//    WHY, so the recruiter's own record never claims they rejected somebody
//    they never saw.

/** Expiry plus this much before a candidate is closed out. */
export const AUTO_CLOSE_GRACE_MS = 48 * 60 * 60 * 1000;

/** Bounded per run: this shares the daily cron's budget with other sweeps. */
const MAX_PER_RUN = 25;

export type AutoCloseResult = {
  considered: number;
  closed: number;
  emailFailed: number;
  failed: number;
};

export async function autoCloseUnfinishedInterviews(
  now: Date = new Date()
): Promise<AutoCloseResult> {
  const cutoff = new Date(now.getTime() - AUTO_CLOSE_GRACE_MS);

  const stale = await prisma.interviewInvite.findMany({
    where: {
      // PENDING never opened it; STARTED opened it and stopped partway.
      // COMPLETED is done, REVOKED was switched off deliberately.
      status: { in: ["PENDING", "STARTED"] },
      expiresAt: { lt: cutoff },
      // Only candidates nobody has made a decision about — see rule 2.
      stage: "INTERVIEW",
      ...LIVE_INVITE_SCOPE,
    },
    orderBy: { expiresAt: "asc" }, // longest-stale first
    take: MAX_PER_RUN,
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

  let closed = 0;
  let emailFailed = 0;
  let failed = 0;

  const senderCache = new Map<string, Awaited<ReturnType<typeof resolveCompanySender>>>();

  for (const invite of stale) {
    try {
      // The stage move happens FIRST and is the idempotency guard: the query
      // above only matches stage INTERVIEW, so a row already closed cannot be
      // picked up again even if the email below fails and we retry next run.
      // Conditional on the stage still being INTERVIEW, so a recruiter who
      // moved this candidate in the same minute wins the race rather than
      // being overwritten.
      const moved = await prisma.interviewInvite.updateMany({
        where: { id: invite.id, stage: "INTERVIEW" },
        data: { stage: "REJECTED", stageUpdatedAt: now, stageUpdatedBy: null },
      });
      if (moved.count === 0) continue; // somebody got there first

      closed++;

      // actorType SYSTEM, and the message says WHY. The recruiter's trail
      // must never read as though they personally rejected a candidate whose
      // interview they never saw.
      await recordInviteEvent({
        inviteId: invite.id,
        type: "STAGE_CHANGED",
        actorType: "SYSTEM",
        message:
          invite.status === "STARTED"
            ? `Closed automatically — ${invite.candidateName} started the interview but did not finish it before the window closed`
            : `Closed automatically — ${invite.candidateName} did not start the interview before the window closed`,
      }).catch(() => {});

      let sender = senderCache.get(invite.recruiterId);
      if (!sender) {
        sender = await resolveCompanySender(invite.recruiterId);
        senderCache.set(invite.recruiterId, sender);
      }

      const result = await sendInterviewNotCompletedEmail(
        invite.candidateEmail,
        invite.candidateName,
        invite.companyName,
        invite.roleTitle,
        { replyToEmail: sender.replyTo, companyLogoUrl: sender.logoUrl, inviteId: invite.id }
      );

      // The stage move stands either way — the candidate IS closed, and
      // reverting it because an email bounced would put a dead row back in
      // the recruiter's live pipeline. But an unsent closing message is
      // exactly the thing that strands somebody, so it goes on the trail.
      if (!result.success) {
        emailFailed++;
        await recordInviteEvent({
          inviteId: invite.id,
          type: "REMINDER_FAILED",
          actorType: "SYSTEM",
          message: `Closed automatically, but the "not completed" email to ${invite.candidateEmail} did not send — they have not been told.`,
        }).catch(() => {});
      }
    } catch (err) {
      failed++;
      logError("interview-auto-close", err);
    }
  }

  return { considered: stale.length, closed, emailFailed, failed };
}

// The assessment half of the same close-out, and a deliberate sibling rather
// than a shared generic: the two stages are selected by different columns and
// mean different things.
//
// What makes an assessment "missed" depends on how far the candidate got:
//
// - **Never started** (`startedAt: null`) — the deadline is `dueAt`, the
//   start-by date in the invite email. An assessment with NO `dueAt` has no
//   stated deadline, so it is never swept: closing somebody out against a
//   date nobody ever gave them is exactly the unfairness this feature is
//   supposed to avoid.
// - **Started and never submitted** — the deadline is `attemptEndsAt`, the
//   server-owned attempt clock stamped at start. `dueAt` is irrelevant by
//   then; they met it.
//
// Both kinds are swept. A take-home nobody sent back by its due date is as
// much a non-completion as an unfinished timed battery, and the candidate is
// owed the same message either way.
//
// Everything else matches the interview sweep and is load-bearing for the
// same reasons: the same grace period (so a recruiter's own recovery action
// wins the race), only invites still sitting at stage ASSESSMENT (so a
// recruiter's decision outranks a deadline), the conditional stage move as
// both idempotency and race guard, a SYSTEM event recording why, and a failed
// email left on the trail rather than reverting a closed candidate into a
// live pipeline.
export async function autoCloseUnfinishedAssessments(
  now: Date = new Date()
): Promise<AutoCloseResult> {
  const cutoff = new Date(now.getTime() - AUTO_CLOSE_GRACE_MS);

  const stale = await prisma.candidateAssessment.findMany({
    where: {
      // SUBMITTED/SCORED are done. SENT was never opened; STARTED was opened
      // and abandoned partway.
      status: { in: ["SENT", "STARTED"] },
      OR: [
        { startedAt: null, dueAt: { lt: cutoff } },
        { startedAt: { not: null }, attemptEndsAt: { lt: cutoff } },
      ],
      invite: {
        ...LIVE_INVITE_SCOPE,
        // Only candidates nobody has made a decision about.
        stage: "ASSESSMENT",
      },
    },
    orderBy: { sentAt: "asc" }, // longest-stale first
    take: MAX_PER_RUN,
    select: {
      id: true,
      startedAt: true,
      invite: {
        select: {
          id: true,
          recruiterId: true,
          candidateName: true,
          candidateEmail: true,
          companyName: true,
          roleTitle: true,
        },
      },
    },
  });

  let closed = 0;
  let emailFailed = 0;
  let failed = 0;

  const senderCache = new Map<string, Awaited<ReturnType<typeof resolveCompanySender>>>();

  for (const assessment of stale) {
    const invite = assessment.invite;
    try {
      const moved = await prisma.interviewInvite.updateMany({
        where: { id: invite.id, stage: "ASSESSMENT" },
        data: { stage: "REJECTED", stageUpdatedAt: now, stageUpdatedBy: null },
      });
      if (moved.count === 0) continue; // somebody got there first

      closed++;

      await recordInviteEvent({
        inviteId: invite.id,
        type: "STAGE_CHANGED",
        actorType: "SYSTEM",
        message: assessment.startedAt
          ? `Closed automatically — ${invite.candidateName} started the assessment but did not submit it before the time ran out`
          : `Closed automatically — ${invite.candidateName} did not start the assessment before the deadline`,
      }).catch(() => {});

      let sender = senderCache.get(invite.recruiterId);
      if (!sender) {
        sender = await resolveCompanySender(invite.recruiterId);
        senderCache.set(invite.recruiterId, sender);
      }

      const result = await sendInterviewNotCompletedEmail(
        invite.candidateEmail,
        invite.candidateName,
        invite.companyName,
        invite.roleTitle,
        {
          replyToEmail: sender.replyTo,
          companyLogoUrl: sender.logoUrl,
          isAssessment: true,
          inviteId: invite.id,
        }
      );

      if (!result.success) {
        emailFailed++;
        await recordInviteEvent({
          inviteId: invite.id,
          type: "REMINDER_FAILED",
          actorType: "SYSTEM",
          message: `Closed automatically, but the "not completed" email to ${invite.candidateEmail} did not send — they have not been told.`,
        }).catch(() => {});
      }
    } catch (err) {
      failed++;
      logError("assessment-auto-close", err);
    }
  }

  return { considered: stale.length, closed, emailFailed, failed };
}
