import { prisma } from "@/lib/prisma";
import { deleteInterviewAnswerVideos, deleteApplicationDocuments } from "@/lib/supabase";
import { logError } from "@/lib/error-log";

// Deleting an applicant COMPLETELY — every trace of one person's application,
// across every model and both storage buckets.
//
// Why this needs a module rather than a `prisma.application.delete()`: only
// three of the seven things attached to an application actually cascade.
//
//   ApplicationEvent   Cascade   goes automatically
//   Offer              Cascade   goes automatically
//   DocumentRequest    Cascade   row goes — but the FILES do not
//   InterviewSession   SetNull   SURVIVES, detached, with its video
//   InterviewInvite    plain string applicationId, no FK — SURVIVES
//   ScreeningAnswer    plain string applicationId, no FK — SURVIVES
//   ApplicationMessage plain string applicationId, no FK — SURVIVES
//
// So the naive delete leaves the candidate's interview recording, their
// screening answers, their messages and their uploaded documents behind,
// with the row that explained what they belonged to now gone. That is worse
// than not deleting: the data is still there and is now unattributable, so
// nobody can find it to remove it later.
//
// This is deliberately a HARD delete, unlike every soft delete elsewhere in
// this app. "Delete permanently" on an interview keeps a tombstone because
// its purpose is to drop the interview CONTENT while preserving the audit
// fact. This function's purpose is the opposite: the candidate asked to be
// gone, or should never have been in the pipeline, and leaving a row with
// their name and email on it does not satisfy that.
//
// Order matters. Storage is emptied BEFORE the rows that point at it, for
// the same reason the interview-video retention sweep does it that way: a
// failure then means "deleted late" and nothing is lost, whereas dropping
// the pointers first orphans the blobs in the bucket with nothing left
// naming them.

export type ApplicationDeletionResult = {
  deleted: true;
  candidateName: string;
  /** What actually went, for the confirmation message and the audit line. */
  removed: {
    interviewSessions: number;
    interviewVideos: number;
    screeningAnswers: number;
    messages: number;
    documents: number;
    invites: number;
  };
};

export async function deleteApplicationCompletely(
  applicationId: string
): Promise<ApplicationDeletionResult | null> {
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      id: true,
      user: { select: { name: true, email: true } },
      documentRequests: { select: { fileUrl: true } },
    },
  });
  if (!application) return null;

  // Sessions are found by applicationId BEFORE the delete nulls it — after
  // the Application row goes, SetNull leaves no way to find them at all.
  const sessions = await prisma.interviewSession.findMany({
    where: { applicationId },
    select: { id: true, recordingPath: true, turns: { select: { videoPath: true } } },
  });

  const videoPaths = sessions.flatMap((s) => [
    ...s.turns.map((t) => t.videoPath),
    s.recordingPath,
  ]).filter((p): p is string => Boolean(p));

  const documentPaths = application.documentRequests
    .map((d) => d.fileUrl)
    .filter((p): p is string => Boolean(p));

  // Storage first, and tolerated if it fails: a blob left behind is a
  // cleanup problem, but refusing to delete the ROWS because a bucket call
  // failed would leave the candidate's name in the pipeline — which is the
  // thing the recruiter actually asked to remove.
  try {
    await deleteInterviewAnswerVideos(videoPaths);
  } catch (err) {
    logError("application-deletion videos", err);
  }
  try {
    await deleteApplicationDocuments(documentPaths);
  } catch (err) {
    logError("application-deletion documents", err);
  }

  const inviteIds = (
    await prisma.interviewInvite.findMany({ where: { applicationId }, select: { id: true } })
  ).map((i) => i.id);

  // One transaction: a half-deleted candidate is the worst outcome here,
  // because the recruiter has been told they are gone.
  const [, screeningAnswers, messages] = await prisma.$transaction([
    // Turns first — they hang off the session, not the application.
    prisma.interviewTurn.deleteMany({ where: { sessionId: { in: sessions.map((s) => s.id) } } }),
    prisma.screeningAnswer.deleteMany({ where: { applicationId } }),
    prisma.applicationMessage.deleteMany({ where: { applicationId } }),
    prisma.interviewSession.deleteMany({ where: { applicationId } }),
    // The shim invite and everything cascading from it (events, candidate
    // sessions, assessments, final interviews, reference requests, offers).
    prisma.interviewInvite.deleteMany({ where: { id: { in: inviteIds } } }),
    // Last: the row the rest hung from. ApplicationEvent, Offer and
    // DocumentRequest cascade here.
    prisma.application.delete({ where: { id: applicationId } }),
  ]);

  return {
    deleted: true,
    candidateName: application.user.name || application.user.email,
    removed: {
      interviewSessions: sessions.length,
      interviewVideos: videoPaths.length,
      screeningAnswers: screeningAnswers.count,
      messages: messages.count,
      documents: documentPaths.length,
      invites: inviteIds.length,
    },
  };
}
