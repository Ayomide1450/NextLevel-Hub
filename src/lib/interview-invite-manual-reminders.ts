import { prisma } from "@/lib/prisma";
import { sendInterviewInviteReminderEmail } from "@/lib/email";
import { recordInviteEvent } from "@/lib/interview-invite-events";
import { logError } from "@/lib/error-log";
import { resolveCompanySender } from "@/lib/company-sender";

// Recruiter-triggered nudges, as opposed to the automatic last-12-hours
// sweep in interview-invite-reminders.ts. Both send the same email; they
// differ only in who decides when.
//
// This exists because the automatic sweep deliberately fires once, late in
// the window — correct as a safety net, useless to a recruiter who is looking
// at eight people who haven't started and wants to chase them NOW, before the
// window is nearly gone. Waiting for the cron is not a workflow.
//
// The two groups are sent separately on purpose, never as one "remind
// everyone" button: a candidate who never opened the invite and a candidate
// who stopped halfway through need different messages (the second one is
// resuming, not starting), and a recruiter usually wants to chase exactly one
// of those groups.
export type ReminderGroup = "NOT_STARTED" | "IN_PROGRESS";

/** Invite statuses each group maps to. STARTED means "began, didn't finish". */
const GROUP_STATUS: Record<ReminderGroup, string[]> = {
  NOT_STARTED: ["PENDING"],
  IN_PROGRESS: ["STARTED"],
};

export function isReminderGroup(value: unknown): value is ReminderGroup {
  return value === "NOT_STARTED" || value === "IN_PROGRESS";
}

// The floor between two reminders to the same candidate, automatic or manual.
// These are cold emails to strangers who never signed up here, and the button
// is one click — without a floor, an impatient recruiter can mail the same
// person four times in an afternoon and get the company's domain marked as
// spam. 6 hours still allows a morning chase and an end-of-day one.
export const MANUAL_REMINDER_COOLDOWN_MS = 6 * 60 * 60 * 1000;

// Mirrors MAX_CANDIDATES_PER_REQUEST in the create route, for the same
// reason: sends are sequential (concurrent ones trip the email provider's own
// rate limit), so this is a runtime budget inside one serverless invocation.
const MAX_PER_REQUEST = 25;

export type ManualReminderResult = {
  group: ReminderGroup;
  /** Matched the group and the recruiter's visibility, before cooldown. */
  considered: number;
  sent: number;
  /** Reminded too recently — see MANUAL_REMINDER_COOLDOWN_MS. */
  skippedRecent: number;
  failed: number;
};

/**
 * Sends one reminder to every candidate in `group` across the recruiter's
 * whole team workspace who hasn't been reminded in the last few hours.
 *
 * `visibleRecruiterIds` comes from getTeamContext — the caller passes it in
 * rather than this module knowing teams exist, same as every interview route.
 */
export async function sendManualInviteReminders(
  group: ReminderGroup,
  visibleRecruiterIds: string[],
  actor: { id: string; name: string },
  now: Date = new Date()
): Promise<ManualReminderResult> {
  const cooldownStart = new Date(now.getTime() - MANUAL_REMINDER_COOLDOWN_MS);

  const candidates = await prisma.interviewInvite.findMany({
    where: {
      recruiterId: { in: visibleRecruiterIds },
      status: { in: GROUP_STATUS[group] },
      deletedAt: null,
      // No expiresAt filter, unlike the automatic sweep. A recruiter chasing
      // in-progress candidates specifically wants the ones whose window has
      // closed — a STARTED session stays resumable past expiry
      // (authorizeInterviewSession allows it), so the link still works. For
      // NOT_STARTED the status filter already excludes anyone who finished,
      // and an expired PENDING invite is the exact case where the recruiter
      // should be prompted to resend rather than silently skipped, so it's
      // surfaced as a send and the email tells the truth about the deadline.
    },
    orderBy: { createdAt: "asc" }, // longest-waiting chased first
    take: MAX_PER_REQUEST,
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
      reminderSentAt: true,
    },
  });

  let sent = 0;
  let skippedRecent = 0;
  let failed = 0;

  // Resolved once per owning recruiter rather than per candidate: a batch is
  // normally one company, and this is a DB round-trip per lookup.
  const senderCache = new Map<string, Awaited<ReturnType<typeof resolveCompanySender>>>();

  for (const invite of candidates) {
    if (invite.reminderSentAt && invite.reminderSentAt > cooldownStart) {
      skippedRecent++;
      continue;
    }

    // Stamped before the send for the same reason the automatic sweep does
    // it: a crash mid-run should cost one missed reminder, not a row that
    // re-sends on every subsequent click.
    await prisma.interviewInvite.update({ where: { id: invite.id }, data: { reminderSentAt: now } });

    try {
      let sender = senderCache.get(invite.recruiterId);
      if (!sender) {
        sender = await resolveCompanySender(invite.recruiterId);
        senderCache.set(invite.recruiterId, sender);
      }

      const resuming = invite.status === "STARTED";
      const result = await sendInterviewInviteReminderEmail(
        invite.candidateEmail,
        invite.candidateName,
        invite.companyName,
        invite.roleTitle,
        `${process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz"}/interview/invite/${invite.token}`,
        invite.expiresAt,
        { resuming, replyToEmail: sender.replyTo, companyLogoUrl: sender.logoUrl }
      );

      if (result.success) {
        sent++;
        // actorType RECRUITER, not SYSTEM: the accountability trail has to
        // distinguish "the cron chased them" from "Sarah chased them", which
        // is the whole point of the event log existing.
        await recordInviteEvent({
          inviteId: invite.id,
          type: "REMINDER_SENT",
          actorType: "RECRUITER",
          actorId: actor.id,
          actorName: actor.name,
          message: resuming
            ? `Reminder sent to ${invite.candidateName} — interview started but not finished`
            : `Reminder sent to ${invite.candidateName} — interview not started yet`,
        });
      } else {
        failed++;
      }
    } catch (err) {
      failed++;
      console.error(`Manual invite reminder failed for ${invite.id}:`, err);
      logError("interview-invite-manual-reminders", err);
    }
  }

  return { group, considered: candidates.length, sent, skippedRecent, failed };
}
