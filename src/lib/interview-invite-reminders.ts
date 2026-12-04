import { prisma } from "@/lib/prisma";
import { sendInterviewInviteReminderEmail, sendAssessmentReminderEmail } from "@/lib/email";
import { recordInviteEvent } from "@/lib/interview-invite-events";
import { logError } from "@/lib/error-log";
import { resolveCompanySender, brandedCompanyName } from "@/lib/company-sender";
import { LIVE_INVITE_SCOPE } from "@/lib/interview-invite-scope";
import { parseSectionPlan } from "@/lib/assessment-sections";
import { totalAllowedSecondsForDisplay } from "@/lib/assessment-timer";

// An invite dies 48 hours after it's issued (INVITE_TTL_MS in
// interview-invite.ts). A candidate who archived the first email meaning to
// come back to it gets no second chance and no warning — they simply find a
// dead link, and the company sees a candidate who "didn't bother", which is
// usually not what happened. One well-timed nudge is the highest-value
// automated message in this whole flow.
//
// Sent when the window is inside its last ~12 hours, so it lands as "today
// is your last chance" rather than being forgotten alongside the original.
// Anything earlier competes with the invite email itself; anything later
// risks arriving after the candidate's working day has ended.
const REMIND_WHEN_REMAINING_MS = 12 * 60 * 60 * 1000;

// Exactly one reminder per 48-hour window, ever. A second nudge on a
// 2-day-old invite is pestering a stranger about an unpaid favour, and this
// is a cold email to someone who never signed up here. A resend clears
// reminderSentAt, which deliberately lets one more go out against the fresh
// window — that's a new invitation, not a repeat.
//
// Kept small per run because this piggybacks the shared synthetic-checks
// budget (Vercel Hobby caps the project at 2 cron jobs and both slots are
// taken — see CLAUDE.md). The route is pinged hourly by cron-job.org, so a
// cap of 10 clears 240 reminders a day, far above any realistic batch.
const MAX_PER_RUN = 10;

export type InviteReminderResult = {
  considered: number;
  sent: number;
  failed: number;
};

/**
 * Nudges candidates who were invited and haven't finished — both those who
 * never started and those who stopped partway. See the `status` filter below
 * for which states qualify and why the rest don't.
 */
export async function sendDueInviteReminders(now: Date = new Date()): Promise<InviteReminderResult> {
  const windowEnd = new Date(now.getTime() + REMIND_WHEN_REMAINING_MS);

  const due = await prisma.interviewInvite.findMany({
    where: {
      // Two different people, both worth chasing, both chased once:
      //
      //   PENDING — invited, never opened it.
      //   STARTED — began the interview and stopped partway. These are the
      //     ones most likely to convert: they've already granted camera
      //     access and answered something, so an abandoned session is
      //     usually an interruption, not a decision. Their session stays
      //     resumable (authorizeInterviewSession lets a STARTED invite with
      //     an IN_PROGRESS session continue past expiry), so this reminder is
      //     genuinely actionable even once the window has closed.
      //
      // Anything else is excluded on purpose: COMPLETED needs nothing, and
      // REVOKED was deliberately switched off by the company — reminding
      // someone about a revoked invite is worse than silence. Deleted
      // invites — by either shape, see LIVE_INVITE_SCOPE — are out for the
      // same reason.
      status: { in: ["PENDING", "STARTED"] },
      reminderSentAt: null,
      // Same visibility scope as the recruiter's list and the manual
      // reminder — the comment above used to claim deleted invites were out
      // while only checking `deletedAt`, which let an invite with a deleted
      // session through. See interview-invite-scope.ts.
      ...LIVE_INVITE_SCOPE,
      // Inside the last stretch of the window, but not already dead: a
      // reminder about an expired invite just advertises a broken link.
      //
      // STARTED is exempt from the upper bound in the code below rather than
      // here — a half-finished interview is still resumable after expiry, so
      // "your window closed" isn't true for them.
      expiresAt: { gt: now, lte: windowEnd },
    },
    orderBy: { expiresAt: "asc" }, // closest to expiry first — they have the least time left
    take: MAX_PER_RUN,
    select: {
      id: true,
      status: true,
      recruiterId: true,
      candidateName: true,
      candidateEmail: true,
      companyName: true,
      roleTitle: true,
      token: true,
      expiresAt: true,
    },
  });

  let sent = 0;
  let failed = 0;

  for (const invite of due) {
    // Stamped BEFORE the send, not after: if the send throws or the function
    // is killed mid-run, the worst case is one candidate who misses a
    // reminder, versus a row that stays due forever and re-sends on every
    // hourly tick until the invite expires.
    await prisma.interviewInvite.update({ where: { id: invite.id }, data: { reminderSentAt: now } });

    try {
      // No fresh code: the original one is still valid for this window, and
      // issuing a new one would invalidate the link in the email the
      // candidate already has — the exact opposite of the point. The code
      // only exists in hashed form here anyway, so the reminder links to the
      // landing page rather than carrying ?c=.
      const resuming = invite.status === "STARTED";
      // Company-branded, same as every other candidate-facing email: the
      // logo and the reply address come from the invite's OWNING recruiter,
      // so a reply reaches the company's inbox rather than vanishing.
      const sender = await resolveCompanySender(invite.recruiterId);
      const result = await sendInterviewInviteReminderEmail(
        invite.candidateEmail,
        invite.candidateName,
        brandedCompanyName(sender, invite.companyName),
        invite.roleTitle,
        `${process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz"}/interview/invite/${invite.token}`,
        invite.expiresAt,
        { resuming, replyToEmail: sender.replyTo, companyLogoUrl: sender.logoUrl }
      );
      if (result.success) {
        sent++;
        await recordInviteEvent({
          inviteId: invite.id,
          type: "REMINDER_SENT",
          actorType: "SYSTEM",
          message: resuming
            ? `Reminder sent to ${invite.candidateName} — interview started but not finished`
            : `Reminder sent to ${invite.candidateName} — invite expires soon`,
        });
      } else {
        failed++;
        // Same reasoning as the manual path: a reminder nobody received is
        // the entry the timeline most needs, and without it the recruiter
        // sees a candidate who "was never chased" with no way to tell that
        // we tried. No nonce is passed above, so the key stays stable per
        // invite window — which is all this sweep needs, since it runs at
        // most once per invite (reminderSentAt: null) and the key's only job
        // is to make two concurrent ticks harmless.
        await recordInviteEvent({
          inviteId: invite.id,
          type: "REMINDER_FAILED",
          actorType: "SYSTEM",
          message: `An automatic reminder to ${invite.candidateName} did not send — ${invite.candidateEmail} has not been contacted.`,
        }).catch(() => {});
      }
    } catch (err) {
      failed++;
      console.error(`Invite reminder failed for ${invite.id}:`, err);
      logError("interview-invite-reminders", err);
    }
  }

  return { considered: due.length, sent, failed };
}

// --- Assessment reminders ---
//
// Lives in this file rather than a module of its own, and is called from the
// same synthetic-checks tick as the invite sweep above, because Vercel Hobby
// caps the project at 2 cron jobs and both slots are taken (see CLAUDE.md).
// One more sweep function on the existing tick costs nothing; a second cron
// entry is not available to spend.

// How long after sending before a nudge goes out, when the assessment has no
// explicit start-by date. A reminder the same day competes with the original
// email and reads as pestering; a day later reads as a reminder.
const ASSESSMENT_QUIET_PERIOD_MS = 24 * 60 * 60 * 1000;

// When there IS a start-by date, the nudge lands inside its last stretch, so
// it arrives as "today is your last chance" rather than being forgotten
// alongside the original. Wider than the invite's 12 hours because an
// assessment deadline is typically days out, not hours.
const ASSESSMENT_REMIND_WHEN_REMAINING_MS = 36 * 60 * 60 * 1000;

const MAX_ASSESSMENTS_PER_RUN = 10;

export type AssessmentReminderResult = {
  considered: number;
  sent: number;
  failed: number;
};

/**
 * Nudges candidates who were sent a live timed assessment and never opened
 * it.
 *
 * Only `status: "SENT"` qualifies. The exclusions are deliberate and each
 * one matters:
 *
 *   STARTED — they are mid-attempt, or their clock already ran out. Either
 *     way the attempt cannot be restarted, so "you haven't started it" is
 *     false and "you haven't finished" is cruel. Nothing we send helps.
 *   SUBMITTED / SCORED — done.
 *   WITHDRAWN — the company switched it off; reminding someone about a
 *     withdrawn assessment is worse than silence.
 *   Deleted invites — same reasoning as the invite sweep.
 */
export async function sendDueAssessmentReminders(
  now: Date = new Date()
): Promise<AssessmentReminderResult> {
  const quietPeriodCutoff = new Date(now.getTime() - ASSESSMENT_QUIET_PERIOD_MS);
  const deadlineWindowEnd = new Date(now.getTime() + ASSESSMENT_REMIND_WHEN_REMAINING_MS);

  const due = await prisma.candidateAssessment.findMany({
    where: {
      kind: "LIVE_TIMED",
      status: "SENT",
      startedAt: null,
      reminderSentAt: null,
      sentAt: { not: null },
      // Same visibility rule as the interview reminder above: an assessment
      // belonging to a candidate the recruiter deleted must not keep emailing
      // them. `deletedAt: null` alone missed the legacy shape where the
      // session was deleted and the invite row left untouched.
      invite: LIVE_INVITE_SCOPE,
      OR: [
        // Has a start-by date: remind inside its final stretch, but only
        // while it is still takeable — a reminder about a dead link just
        // advertises a broken one.
        { dueAt: { gt: now, lte: deadlineWindowEnd } },
        // No start-by date: remind once the quiet period has passed.
        { dueAt: null, sentAt: { lte: quietPeriodCutoff } },
      ],
    },
    // Anything with a real deadline goes first — those candidates have the
    // least time left. Nulls sort last on `asc` in Postgres.
    orderBy: [{ dueAt: "asc" }, { sentAt: "asc" }],
    take: MAX_ASSESSMENTS_PER_RUN,
    select: {
      id: true,
      token: true,
      dueAt: true,
      durationSeconds: true,
      sectionsJson: true,
      extraTimeSeconds: true,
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

  let sent = 0;
  let failed = 0;

  for (const assessment of due) {
    // Stamped BEFORE the send, same contract as the invite sweep: if the
    // send throws or the function is killed mid-run, the worst case is one
    // candidate who misses a reminder, rather than a row that stays due
    // forever and re-sends on every hourly tick.
    await prisma.candidateAssessment.update({
      where: { id: assessment.id },
      data: { reminderSentAt: now },
    });

    try {
      const sender = await resolveCompanySender(assessment.invite.recruiterId);
      const result = await sendAssessmentReminderEmail(
        assessment.invite.candidateEmail,
        assessment.invite.candidateName,
        brandedCompanyName(sender, assessment.invite.companyName),
        assessment.invite.roleTitle,
        `${process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz"}/assessment/${assessment.token}`,
        {
          // The accommodation is included, because the candidate is being
          // told how long they personally get — not what the standard is.
          // The battery total from the snapshotted plan. durationSeconds
          // alone is the role section's allowance, so using it here would
          // tell a candidate the test is half as long as it is.
          // A pre-battery row has no plan, and would otherwise tell a real
          // candidate their test is 0 minutes long.
          durationSeconds: totalAllowedSecondsForDisplay(
            parseSectionPlan(assessment.sectionsJson),
            assessment.durationSeconds,
            assessment.extraTimeSeconds
          ),
          dueAt: assessment.dueAt,
          replyToEmail: sender.replyTo,
          companyLogoUrl: sender.logoUrl,
        }
      );

      if (result.success) {
        sent++;
        await recordInviteEvent({
          inviteId: assessment.invite.id,
          type: "REMINDER_SENT",
          actorType: "SYSTEM",
          message: `Assessment reminder sent to ${assessment.invite.candidateName} — not started yet`,
        });
      } else {
        failed++;
      }
    } catch (err) {
      failed++;
      console.error(`Assessment reminder failed for ${assessment.id}:`, err);
      logError("assessment-reminders", err);
    }
  }

  return { considered: due.length, sent, failed };
}
