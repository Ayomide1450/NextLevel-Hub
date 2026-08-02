import { prisma } from "@/lib/prisma";

export type ApplicationEventType =
  | "CREATED"
  | "STATUS_CHANGED"
  | "MESSAGE"
  | "INTERVIEW_SCHEDULED"
  | "SCREENING_REQUESTED"
  | "SCREENING_COMPLETED"
  | "TAG_ADDED"
  | "TAG_REMOVED"
  | "VIEWED"
  | "WITHDRAWN"
  | "INTERVIEW_ACCEPTED"
  | "INTERVIEW_DECLINED"
  | "OFFER_SENT"
  | "OFFER_ACCEPTED"
  | "OFFER_DECLINED"
  | "DOCUMENT_REQUESTED"
  | "DOCUMENT_UPLOADED";

export type ApplicationEventActor = "CANDIDATE" | "RECRUITER" | "SYSTEM";

/**
 * Append-only timeline entry for one application — the audit trail /
 * activity-history surface candidates and recruiters both see on an
 * application's detail view. Fire-and-forget from every caller, same
 * convention as createNotification in application-notify.ts: a failed
 * timeline write should never block the actual application action.
 */
export async function recordApplicationEvent({
  applicationId,
  type,
  actorType,
  actorName,
  message,
}: {
  applicationId: string;
  type: ApplicationEventType;
  actorType: ApplicationEventActor;
  actorName?: string | null;
  message: string;
}): Promise<void> {
  await prisma.applicationEvent
    .create({ data: { applicationId, type, actorType, actorName: actorName ?? null, message } })
    .catch(() => {});
}
