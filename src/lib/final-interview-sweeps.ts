import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/error-log";
import { resolveCompanySender, brandedCompanyName } from "@/lib/company-sender";
import { recordInviteEvent } from "@/lib/interview-invite-events";
import { sendFinalInterviewReminderEmail } from "@/lib/email";
import { notifyFinalInterviewOfferLapsed } from "@/lib/interview-invite-notify";
import { allSlotsLapsed } from "@/lib/final-interview-slots";

/**
 * The two things that have to happen to a final interview while nobody is
 * looking: remind the candidate before it, and tell the recruiter when an
 * offer went unanswered.
 *
 * Both piggyback on the daily `synthetic-checks` cron, like every other sweep
 * in this app — Vercel Hobby caps the project at 2 cron jobs and both slots
 * are taken (see CLAUDE.md). That route is also pinged hourly by the external
 * cron-job.org health check, which is what makes a "24 hours before" reminder
 * land within an hour of the right time rather than once a day at 06:00.
 */

/** Remind this far ahead. */
const REMIND_WITHIN_MS = 26 * 60 * 60 * 1000;

/**
 * And no earlier than this.
 *
 * The pair gives a window rather than a point, because the sweep runs hourly
 * and "exactly 24 hours before" would be missed by any run that didn't line
 * up. The lower bound stops an interview booked for two hours from now being
 * "reminded" about immediately — at that range the confirmation email they
 * just received IS the reminder, and a second one a minute later reads as a
 * system fault.
 */
const REMIND_NO_SOONER_THAN_MS = 3 * 60 * 60 * 1000;

/** Bounded per run, same as every other sweep sharing the route's budget. */
const MAX_PER_RUN = 25;

export type SweepResult = { considered: number; actioned: number; failed: number };

/**
 * One reminder per booked interview, the day before.
 *
 * Fires only for interviews still SCHEDULED: a cancelled or completed one has
 * nothing to remind anybody about. The conditional `updateMany` on
 * `reminderSentAt: null` is the idempotency guard — two overlapping cron runs
 * both read the same row and only one can claim it, which is the same pattern
 * the invite and assessment reminder sweeps use. The claim happens BEFORE the
 * send, so the worst case is a reminder nobody received rather than four
 * reminders in a row.
 */
export async function sendDueFinalInterviewReminders(
  now: Date = new Date()
): Promise<SweepResult> {
  const result: SweepResult = { considered: 0, actioned: 0, failed: 0 };

  const due = await prisma.finalInterview.findMany({
    where: {
      status: "SCHEDULED",
      reminderSentAt: null,
      scheduledAt: {
        gte: new Date(now.getTime() + REMIND_NO_SOONER_THAN_MS),
        lte: new Date(now.getTime() + REMIND_WITHIN_MS),
      },
      invite: { deletedAt: null },
    },
    orderBy: { scheduledAt: "asc" },
    take: MAX_PER_RUN,
    select: {
      id: true,
      token: true,
      scheduledAt: true,
      durationMins: true,
      format: true,
      inviteId: true,
      invite: {
        select: {
          candidateName: true,
          candidateEmail: true,
          companyName: true,
          roleTitle: true,
          recruiterId: true,
        },
      },
    },
  });

  result.considered = due.length;

  for (const row of due) {
    if (!row.scheduledAt) continue;
    try {
      const claimed = await prisma.finalInterview.updateMany({
        where: { id: row.id, reminderSentAt: null },
        data: { reminderSentAt: now },
      });
      if (claimed.count === 0) continue;

      const sender = await resolveCompanySender(row.invite.recruiterId).catch(() => ({
        replyTo: null,
        logoUrl: null,
        companyName: null,
      }));

      const email = await sendFinalInterviewReminderEmail(
        row.invite.candidateEmail,
        row.invite.candidateName,
        brandedCompanyName(sender, row.invite.companyName),
        row.invite.roleTitle,
        `${appUrl()}/interview/final/${row.token}`,
        {
          scheduledAt: row.scheduledAt,
          durationMins: row.durationMins,
          format: row.format,
          replyToEmail: sender.replyTo,
          companyLogoUrl: sender.logoUrl,
        }
      );

      // DUPLICATE is not a failure: the provider already holds this exact
      // reminder for this appointment, so the candidate has been told.
      if (!email.success && email.outcome !== "DUPLICATE") {
        result.failed++;
        continue;
      }

      result.actioned++;
      await recordInviteEvent({
        inviteId: row.inviteId,
        type: "REMINDER_SENT",
        actorType: "SYSTEM",
        message: `Reminded ${row.invite.candidateName} about their final interview`,
      }).catch(() => {});
    } catch (err) {
      result.failed++;
      logError("final-interview-reminder-sweep", err);
    }
  }

  return result;
}

/**
 * Tells the recruiter when every time they offered has passed unbooked.
 *
 * The candidate already sees an honest screen for this ("these times have
 * passed, ask for fresh ones"). The recruiter saw nothing at all, which is
 * the worse half: the candidate at least knows to act, while the company is
 * left believing somebody is still deciding. For a shortlist of seven that is
 * seven pages to check by hand.
 *
 * The offer is CANCELLED rather than left hanging, because its times are all
 * in the past — leaving it live would also block a fresh offer, since only one
 * may be outstanding per candidate. So the notification and the cancellation
 * are the same act: the recruiter is told, and is immediately able to re-offer.
 *
 * Note this does NOT reject the candidate. An unanswered offer is not a
 * decision about them, and the close-out sweeps that do send rejections are
 * deliberately a separate thing from this.
 */
export async function closeLapsedFinalInterviewOffers(
  now: Date = new Date()
): Promise<SweepResult> {
  const result: SweepResult = { considered: 0, actioned: 0, failed: 0 };

  const outstanding = await prisma.finalInterview.findMany({
    where: {
      status: "AWAITING_CANDIDATE",
      invite: { deletedAt: null },
      // Cheap pre-filter: nothing can have lapsed while a slot is still in
      // the future. The authoritative check is allSlotsLapsed below, which
      // also accounts for the booking lead time.
      slots: { none: { startsAt: { gt: now }, status: "OPEN" } },
    },
    orderBy: { createdAt: "asc" },
    take: MAX_PER_RUN,
    select: {
      id: true,
      inviteId: true,
      slots: { select: { startsAt: true, status: true } },
      invite: {
        select: { candidateName: true, roleTitle: true, recruiterId: true },
      },
    },
  });

  result.considered = outstanding.length;

  for (const row of outstanding) {
    try {
      if (!allSlotsLapsed(row.slots, now)) continue;

      const claimed = await prisma.finalInterview.updateMany({
        where: { id: row.id, status: "AWAITING_CANDIDATE" },
        data: { status: "CANCELLED" },
      });
      if (claimed.count === 0) continue;

      await prisma.interviewSlot.updateMany({
        where: { finalInterviewId: row.id, status: "OPEN" },
        data: { status: "WITHDRAWN" },
      });

      result.actioned++;

      await notifyFinalInterviewOfferLapsed({
        recruiterId: row.invite.recruiterId,
        candidateName: row.invite.candidateName,
        roleTitle: row.invite.roleTitle,
      }).catch(() => {});

      await recordInviteEvent({
        inviteId: row.inviteId,
        type: "FINAL_INTERVIEW_CANCELLED",
        actorType: "SYSTEM",
        message: `The interview times offered to ${row.invite.candidateName} all passed without being booked`,
      }).catch(() => {});
    } catch (err) {
      result.failed++;
      logError("final-interview-lapse-sweep", err);
    }
  }

  return result;
}

function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz";
}
