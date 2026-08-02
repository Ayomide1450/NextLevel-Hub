import { prisma } from "@/lib/prisma";
import { recordApplicationEvent } from "@/lib/application-events";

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
  status: string,
  applicationId?: string
): Promise<void> {
  const message = `Your application for "${jobTitle}" at ${orgName} is now ${humanizeStatus(status)}.`;
  await createNotification(candidateUserId, "APPLICATION_STATUS", message);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "STATUS_CHANGED", actorType: "RECRUITER", message: `Moved to ${humanizeStatus(status)}` });
  }
}

export async function notifyNewApplicationMessage(
  recipientUserId: string,
  senderName: string,
  jobTitle: string,
  applicationId?: string,
  senderRole?: "CANDIDATE" | "RECRUITER"
): Promise<void> {
  await createNotification(recipientUserId, "APPLICATION_MESSAGE", `${senderName} sent you a message about "${jobTitle}".`);
  if (applicationId && senderRole) {
    recordApplicationEvent({ applicationId, type: "MESSAGE", actorType: senderRole, actorName: senderName, message: `${senderName} sent a message` });
  }
}

export async function notifyInterviewScheduled(
  candidateUserId: string,
  jobTitle: string,
  orgName: string,
  dateTimeLabel: string,
  applicationId?: string
): Promise<void> {
  await createNotification(candidateUserId, "INTERVIEW_SCHEDULED", `Interview scheduled for "${jobTitle}" at ${orgName} — ${dateTimeLabel}.`);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "INTERVIEW_SCHEDULED", actorType: "RECRUITER", message: `Interview scheduled — ${dateTimeLabel}` });
  }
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

// Fired once, the first time a recruiter opens an applicant's card (see
// POST /api/recruiter/applications/[id]/mark-viewed) — the "your
// application was viewed" signal both LinkedIn and Indeed send candidates,
// which this platform had no equivalent of at all before. Deliberately
// doesn't name the recruiter, same anonymity LinkedIn's own version uses.
export async function notifyApplicationViewed(
  candidateUserId: string,
  jobTitle: string,
  orgName: string,
  applicationId?: string
): Promise<void> {
  await createNotification(candidateUserId, "APPLICATION_VIEWED", `${orgName} viewed your application for "${jobTitle}".`);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "VIEWED", actorType: "RECRUITER", message: "Recruiter viewed the application" });
  }
}

export async function notifyInterviewAccepted(
  recruiterId: string,
  candidateName: string,
  jobTitle: string,
  applicationId?: string
): Promise<void> {
  await createNotification(recruiterId, "INTERVIEW_ACCEPTED", `${candidateName} confirmed the interview time for "${jobTitle}".`);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "INTERVIEW_ACCEPTED", actorType: "CANDIDATE", actorName: candidateName, message: "Candidate confirmed the interview time" });
  }
}

export async function notifyInterviewDeclined(
  recruiterId: string,
  candidateName: string,
  jobTitle: string,
  applicationId?: string
): Promise<void> {
  await createNotification(recruiterId, "INTERVIEW_DECLINED", `${candidateName} can't make the proposed interview time for "${jobTitle}" — a new time is needed.`);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "INTERVIEW_DECLINED", actorType: "CANDIDATE", actorName: candidateName, message: "Candidate declined the proposed interview time" });
  }
}

export async function notifyOfferSent(
  candidateUserId: string,
  jobTitle: string,
  orgName: string,
  applicationId?: string
): Promise<void> {
  await createNotification(candidateUserId, "OFFER_SENT", `${orgName} sent you an offer for "${jobTitle}".`);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "OFFER_SENT", actorType: "RECRUITER", message: "Offer sent" });
  }
}

export async function notifyOfferAccepted(
  recruiterId: string,
  candidateName: string,
  jobTitle: string,
  applicationId?: string
): Promise<void> {
  await createNotification(recruiterId, "OFFER_ACCEPTED", `${candidateName} accepted your offer for "${jobTitle}".`);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "OFFER_ACCEPTED", actorType: "CANDIDATE", actorName: candidateName, message: "Candidate accepted the offer" });
  }
}

export async function notifyOfferDeclined(
  recruiterId: string,
  candidateName: string,
  jobTitle: string,
  applicationId?: string
): Promise<void> {
  await createNotification(recruiterId, "OFFER_DECLINED", `${candidateName} declined your offer for "${jobTitle}".`);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "OFFER_DECLINED", actorType: "CANDIDATE", actorName: candidateName, message: "Candidate declined the offer" });
  }
}

export async function notifyDocumentRequested(
  candidateUserId: string,
  jobTitle: string,
  orgName: string,
  label: string,
  applicationId?: string
): Promise<void> {
  await createNotification(candidateUserId, "DOCUMENT_REQUESTED", `${orgName} requested "${label}" for your "${jobTitle}" application.`);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "DOCUMENT_REQUESTED", actorType: "RECRUITER", message: `Requested "${label}"` });
  }
}

export async function notifyDocumentUploaded(
  recruiterId: string,
  candidateName: string,
  jobTitle: string,
  label: string,
  applicationId?: string
): Promise<void> {
  await createNotification(recruiterId, "DOCUMENT_UPLOADED", `${candidateName} uploaded "${label}" for their "${jobTitle}" application.`);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "DOCUMENT_UPLOADED", actorType: "CANDIDATE", actorName: candidateName, message: `Uploaded "${label}"` });
  }
}

export async function notifyApplicationWithdrawn(
  recruiterId: string,
  candidateName: string,
  jobTitle: string,
  applicationId?: string
): Promise<void> {
  await createNotification(recruiterId, "APPLICATION_WITHDRAWN", `${candidateName} withdrew their application for "${jobTitle}".`);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "WITHDRAWN", actorType: "CANDIDATE", actorName: candidateName, message: "Candidate withdrew the application" });
  }
}

export async function notifyScreeningRequested(
  candidateUserId: string,
  orgName: string,
  jobTitle: string,
  applicationId?: string
): Promise<void> {
  await createNotification(candidateUserId, "SCREENING_REQUESTED", `${orgName} requested an AI screening interview for your "${jobTitle}" application.`);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "SCREENING_REQUESTED", actorType: "RECRUITER", message: "AI screening interview requested" });
  }
}

// Closes the loop on notifyScreeningRequested above — without this, a
// recruiter who requests a screening interview has no way to know it's done
// short of manually reopening that applicant's card later.
export async function notifyScreeningCompleted(
  recruiterId: string,
  candidateName: string,
  jobTitle: string,
  applicationId?: string
): Promise<void> {
  await createNotification(recruiterId, "SCREENING_COMPLETED", `${candidateName} completed the AI screening interview you requested for "${jobTitle}".`);
  if (applicationId) {
    recordApplicationEvent({ applicationId, type: "SCREENING_COMPLETED", actorType: "CANDIDATE", actorName: candidateName, message: "AI screening interview completed" });
  }
}
