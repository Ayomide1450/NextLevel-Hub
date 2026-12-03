import { prisma } from "@/lib/prisma";

// Company-side notifications for referred interviews. Kept separate from
// application-notify.ts because none of this touches an Application: a
// company-referred candidate never applied to anything here, so there is no
// application timeline to record an ApplicationEvent against — which is the
// thing every function in that file does.
//
// Fire-and-forget by convention, same as application-notify.ts and
// logError: a failed notification must never roll back the interview action
// that triggered it. Callers use `.catch(() => {})`.

async function createNotification(userId: string, type: string, message: string): Promise<void> {
  await prisma.notification.create({ data: { userId, type, message } }).catch(() => {});
}

/**
 * Tells the inviting recruiter their candidate finished and a report is
 * ready. This is the only signal they get — they sent an invite email and
 * stopped watching, so without this the report sits unread until they
 * happen to reopen the invite list.
 *
 * The score is included deliberately: the whole point for a company
 * screening a LinkedIn pipeline is to know which reports are worth opening
 * first.
 */
export async function notifyInviteInterviewCompleted(args: {
  recruiterId: string;
  inviteId: string;
  candidateName: string;
  roleTitle: string;
  overallScore: number;
}): Promise<void> {
  await createNotification(
    args.recruiterId,
    "AI_INTERVIEW_COMPLETED",
    `${args.candidateName} completed their AI interview for "${args.roleTitle}" — scored ${args.overallScore}/100. View the full report.`
  );
}

/**
 * Tells the recruiter the candidate has actually opened the link and begun,
 * which is the difference between "they're ignoring us" and "it's in
 * progress" when a company is chasing a pipeline. Deliberately silent about
 * anything the candidate has said — mid-interview content is not the
 * company's to see until it's submitted and scored.
 */
export async function notifyInviteInterviewStarted(args: {
  recruiterId: string;
  candidateName: string;
  roleTitle: string;
}): Promise<void> {
  await createNotification(
    args.recruiterId,
    "AI_INTERVIEW_STARTED",
    `${args.candidateName} started their AI interview for "${args.roleTitle}".`
  );
}

/**
 * Tells the recruiter that every interview time they offered passed without
 * the candidate picking one.
 *
 * The candidate already sees an honest screen for this. The recruiter saw
 * nothing at all, which is the worse half: the candidate at least knows to
 * act, while the company is left believing somebody is still deciding. For a
 * shortlist, that is one page per candidate to check by hand.
 *
 * Deliberately worded as a scheduling fact, not a verdict. An unanswered
 * offer is not a decision about the candidate, and the sweeps that do send
 * rejections are a separate thing on purpose.
 */
export async function notifyFinalInterviewOfferLapsed(args: {
  recruiterId: string;
  candidateName: string;
  roleTitle: string;
}): Promise<void> {
  await createNotification(
    args.recruiterId,
    "FINAL_INTERVIEW_LAPSED",
    `${args.candidateName} didn't pick a time for their "${args.roleTitle}" interview before the times you offered passed. You can offer new ones from their report.`
  );
}
