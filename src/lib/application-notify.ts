import { prisma } from "@/lib/prisma";

/**
 * In-app notifications for the hiring pipeline — the `Notification` model
 * and /app/notifications UI already existed but were only ever populated by
 * admin announcements/campaigns. Email (sendApplicationStatusEmail) only
 * covers 4 of 11 ApplicationStatus values; every real transition should tell
 * the candidate *something*, even the ones that don't warrant an email.
 * Fire-and-forget in spirit, same convention as logError/sendAlertEmail
 * callers elsewhere — a failed notification write should never block the
 * actual application action from completing.
 */
async function createNotification(userId: string, type: string, message: string): Promise<void> {
  await prisma.notification.create({ data: { userId, type, message } }).catch(() => {});
}

function humanizeStatus(status: string): string {
  return status.toLowerCase().replace(/_/g, " ");
}

export async function notifyApplicationStatusChanged(
  candidateUserId: string,
  jobTitle: string,
  orgName: string,
  status: string
): Promise<void> {
  await createNotification(
    candidateUserId,
    "APPLICATION_STATUS",
    `Your application for "${jobTitle}" at ${orgName} is now ${humanizeStatus(status)}.`
  );
}

export async function notifyNewApplicationMessage(
  recipientUserId: string,
  senderName: string,
  jobTitle: string
): Promise<void> {
  await createNotification(
    recipientUserId,
    "APPLICATION_MESSAGE",
    `${senderName} sent you a message about "${jobTitle}".`
  );
}

export async function notifyInterviewScheduled(
  candidateUserId: string,
  jobTitle: string,
  orgName: string,
  dateTimeLabel: string
): Promise<void> {
  await createNotification(
    candidateUserId,
    "INTERVIEW_SCHEDULED",
    `Interview scheduled for "${jobTitle}" at ${orgName} — ${dateTimeLabel}.`
  );
}

export async function notifyNewApplication(
  recruiterId: string,
  candidateName: string,
  jobTitle: string
): Promise<void> {
  await createNotification(
    recruiterId,
    "NEW_APPLICATION",
    `${candidateName} applied to "${jobTitle}".`
  );
}

export async function notifyCandidateInvite(
  candidateUserId: string,
  orgName: string,
  jobTitle: string
): Promise<void> {
  await createNotification(
    candidateUserId,
    "CANDIDATE_INVITE",
    `${orgName} invited you to apply for "${jobTitle}".`
  );
}

export async function notifyScreeningRequested(
  candidateUserId: string,
  orgName: string,
  jobTitle: string
): Promise<void> {
  await createNotification(
    candidateUserId,
    "SCREENING_REQUESTED",
    `${orgName} requested an AI screening interview for your "${jobTitle}" application.`
  );
}

// Closes the loop on notifyScreeningRequested above — without this, a
// recruiter who requests a screening interview has no way to know it's done
// short of manually reopening that applicant's card later.
export async function notifyScreeningCompleted(
  recruiterId: string,
  candidateName: string,
  jobTitle: string
): Promise<void> {
  await createNotification(
    recruiterId,
    "SCREENING_COMPLETED",
    `${candidateName} completed the AI screening interview you requested for "${jobTitle}".`
  );
}
