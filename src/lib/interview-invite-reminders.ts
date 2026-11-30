import { prisma } from "@/lib/prisma";
import { sendInterviewInviteReminderEmail } from "@/lib/email";
import { recordInviteEvent } from "@/lib/interview-invite-events";
import { logError } from "@/lib/error-log";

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
 * Nudges candidates whose invite is about to expire and who haven't started.
 *
 * Only PENDING invites qualify: STARTED means they're already in (and
 * authorizeInterviewSession lets them finish past expiry), COMPLETED needs
 * nothing, and REVOKED was deliberately switched off by the company —
 * reminding someone about an invite that was revoked would be worse than
 * silence. Deleted invites are excluded for the same reason.
 */
export async function sendDueInviteReminders(now: Date = new Date()): Promise<InviteReminderResult> {
  const windowEnd = new Date(now.getTime() + REMIND_WHEN_REMAINING_MS);

  const due = await prisma.interviewInvite.findMany({
    where: {
      status: "PENDING",
      reminderSentAt: null,
      deletedAt: null,
      // Inside the last stretch of the window, but not already dead: a
      // reminder about an expired invite just advertises a broken link.
      expiresAt: { gt: now, lte: windowEnd },
    },
    orderBy: { expiresAt: "asc" }, // closest to expiry first — they have the least time left
    take: MAX_PER_RUN,
    select: {
      id: true,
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
      const result = await sendInterviewInviteReminderEmail(
        invite.candidateEmail,
        invite.candidateName,
        invite.companyName,
        invite.roleTitle,
        `${process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz"}/interview/invite/${invite.token}`,
        invite.expiresAt
      );
      if (result.success) {
        sent++;
        await recordInviteEvent({
          inviteId: invite.id,
          type: "REMINDER_SENT",
          actorType: "SYSTEM",
          message: `Reminder sent to ${invite.candidateName} — invite expires soon`,
        });
      } else {
        failed++;
      }
    } catch (err) {
      failed++;
      console.error(`Invite reminder failed for ${invite.id}:`, err);
      logError("interview-invite-reminders", err);
    }
  }

  return { considered: due.length, sent, failed };
}
