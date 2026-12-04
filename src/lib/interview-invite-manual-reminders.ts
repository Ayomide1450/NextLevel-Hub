import { prisma } from "@/lib/prisma";
import { sendInterviewInviteReminderEmail } from "@/lib/email";
import { recordInviteEvent } from "@/lib/interview-invite-events";
import { logError } from "@/lib/error-log";
import { resolveCompanySender, brandedCompanyName } from "@/lib/company-sender";
import { LIVE_INVITE_SCOPE } from "@/lib/interview-invite-scope";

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
  /**
   * The provider already had an identical email for this candidate. Counted
   * apart from `failed` because it is not a failure and must never be
   * reported as one — that conflation is exactly what made this feature
   * report "Reminded 0 candidates. 11 didn't send." for eleven candidates who
   * had all already been emailed. See EmailSendOutcome in lib/email.ts.
   */
  alreadyDelivered: number;
  /**
   * NOT_STARTED invites whose window has closed. Not emailed, because the
   * link in that email cannot be used — reminding them is advertising a
   * broken link. Reported so the recruiter is told to Resend instead, which
   * is the action that actually helps.
   */
  expiredNeedsResend: number;
  failed: number;
};

/**
 * Puts a failed reminder on the candidate's own timeline.
 *
 * Fire-and-forget like every other trail write — a failed log must never be
 * why the rest of the batch stops.
 */
async function recordReminderFailure(
  invite: { id: string; candidateName: string; candidateEmail: string },
  actor: { id: string; name: string },
  resuming: boolean,
  cause: string
): Promise<void> {
  await recordInviteEvent({
    inviteId: invite.id,
    type: "REMINDER_FAILED",
    actorType: "RECRUITER",
    actorId: actor.id,
    actorName: actor.name,
    message: `${actor.name} tried to remind ${invite.candidateName}${
      resuming ? " to finish their interview" : " to start their interview"
    }, but the email did not send — ${cause}. ${invite.candidateEmail} has not been contacted.`,
  }).catch(() => {});
}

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
      // The SAME scope the recruiter's list renders — see
      // interview-invite-scope.ts. This used to be a bare `deletedAt: null`,
      // which missed invites whose session had been deleted: thirteen
      // candidates the recruiter had deleted were invisible in the UI and
      // still being emailed by this button, with no way to see or stop it.
      ...LIVE_INVITE_SCOPE,
      // Expiry is filtered PER GROUP, because the two groups genuinely
      // differ on whether an expired link still works.
      //
      // IN_PROGRESS keeps no upper bound: the verify route has an explicit
      // `resumingInProgress` escape hatch, so a STARTED candidate really can
      // resume after the window closes, and chasing them is the whole point.
      //
      // NOT_STARTED must exclude expired invites. There is no such escape
      // hatch for PENDING — isInviteUsable fails on expiry and the candidate
      // is turned away — so the reminder would send somebody a link that is
      // guaranteed to reject them, asking them to do something they cannot
      // do. An earlier version here reasoned that an expired PENDING invite
      // is "the case where the recruiter should be prompted to resend, so
      // surface it as a send and let the email tell the truth about the
      // deadline". That is backwards: it tells the CANDIDATE about a dead
      // link, when the person who needs telling is the recruiter, and the
      // action that helps is Resend (a fresh 48h link and code), not another
      // copy of the dead one. The automatic sweep already bounded this for
      // exactly this reason.
      ...(group === "NOT_STARTED" ? { expiresAt: { gt: now } } : {}),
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

  // Counted, not silently dropped. "Reminded 0 candidates" with eleven
  // people visibly waiting is the kind of silence that reads as a broken
  // button — which is the failure this whole feature has already had once.
  // The recruiter needs the reason AND the action: these need Resend.
  const expiredNeedsResend =
    group === "NOT_STARTED"
      ? await prisma.interviewInvite.count({
          where: {
            recruiterId: { in: visibleRecruiterIds },
            status: { in: GROUP_STATUS[group] },
            ...LIVE_INVITE_SCOPE,
            expiresAt: { lte: now },
          },
        })
      : 0;

  let sent = 0;
  let skippedRecent = 0;
  let alreadyDelivered = 0;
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
    // re-sends on every subsequent click. Rolled back below if the send
    // actually failed — otherwise a send that never happened still burns the
    // 6-hour cooldown, and the recruiter cannot get a reminder out at all.
    const previousReminderSentAt = invite.reminderSentAt;
    await prisma.interviewInvite.update({ where: { id: invite.id }, data: { reminderSentAt: now } });

    const restoreCooldown = async () => {
      try {
        await prisma.interviewInvite.update({
          where: { id: invite.id },
          data: { reminderSentAt: previousReminderSentAt },
        });
      } catch (rollbackErr) {
        logError("interview-invite-manual-reminders rollback", rollbackErr);
      }
    };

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
        brandedCompanyName(sender, invite.companyName),
        invite.roleTitle,
        `${process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz"}/interview/invite/${invite.token}`,
        invite.expiresAt,
        {
          resuming,
          replyToEmail: sender.replyTo,
          companyLogoUrl: sender.logoUrl,
          // Scopes the idempotency key to THIS reminder. Without it the key
          // was constant per invite, so the automatic sweep's single send
          // claimed it and every manual reminder afterwards collided and was
          // reported as a failed send, permanently.
          reminderNonce: now.toISOString(),
        }
      );

      if (result.outcome === "DUPLICATE") {
        // Not a failure and not a fresh send: the candidate already has an
        // identical email. Reported separately so nobody is told to chase
        // someone who was already contacted.
        alreadyDelivered++;
      } else if (result.success) {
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
        await restoreCooldown();
        // The failure is the case that most needs a trail entry, not least:
        // somebody has to chase it by hand, and the recruiter is being told
        // to do exactly that. Written to the candidate's own timeline (which
        // the recruiter can see) as well as ErrorLog (which only admins can),
        // because an unexplained "didn't send" with nothing behind it is the
        // whole reason this was unretraceable.
        await recordReminderFailure(invite, actor, resuming, "the email provider rejected the send");
        logError(
          "interview-invite-manual-reminders",
          new Error(`Reminder to ${invite.candidateEmail} (invite ${invite.id}) was not accepted by any provider`)
        );
      }
    } catch (err) {
      failed++;
      await restoreCooldown();
      console.error(`Manual invite reminder failed for ${invite.id}:`, err);
      await recordReminderFailure(invite, actor, invite.status === "STARTED", "an unexpected error");
      logError("interview-invite-manual-reminders", err);
    }
  }

  return {
    group,
    considered: candidates.length,
    sent,
    skippedRecent,
    alreadyDelivered,
    expiredNeedsResend,
    failed,
  };
}
