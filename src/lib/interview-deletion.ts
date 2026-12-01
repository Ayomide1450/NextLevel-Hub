import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { deleteInterviewAnswerVideos } from "@/lib/supabase";

// Two distinct operations, deliberately not one:
//
// archiveInterviewSession() is what the recruiter's "Delete" button does. It
// moves the interview out of the active list and into the Deleted view and
// nothing else — report, scores, transcript and recordings all stay put,
// because the obvious mistake to make from a list of candidates is deleting
// the wrong one, and a delete you can't undo isn't a delete, it's a trap.
//
// deleteInterviewSession() below is the irreversible purge: it drops the
// video blobs and the turns and clears the report. Reachable only from the
// Deleted view, as an explicit second decision.
export async function archiveInterviewSession(
  sessionId: string,
  deletedBy: string
): Promise<boolean> {
  const session = await prisma.interviewSession.findUnique({
    where: { id: sessionId },
    select: { status: true },
  });
  if (!session || session.status === "DELETED") return false;

  const now = new Date();
  await prisma.$transaction([
    prisma.interviewSession.update({
      where: { id: sessionId },
      data: { status: "DELETED", deletedAt: now },
    }),
    // The invite is flagged too, not just the session. Flagging only the
    // session is what left deleted interviews showing in the recruiter's
    // list: the list is built from invites, and nothing on the invite row
    // said anything had happened.
    prisma.interviewInvite.updateMany({
      where: { sessionId },
      data: { deletedAt: now, deletedBy },
    }),
  ]);

  return true;
}

export async function restoreInterviewSession(sessionId: string): Promise<boolean> {
  const session = await prisma.interviewSession.findUnique({
    where: { id: sessionId },
    select: { status: true, completedAt: true, report: true },
  });
  if (!session || session.status !== "DELETED") return false;
  // A purged interview can't be restored — its turns and report are gone, so
  // "restoring" it would put an empty shell back in the active list.
  if (session.report === null) return false;

  await prisma.$transaction([
    prisma.interviewSession.update({
      where: { id: sessionId },
      data: { status: session.completedAt ? "COMPLETED" : "IN_PROGRESS", deletedAt: null },
    }),
    prisma.interviewInvite.updateMany({
      where: { sessionId },
      data: { deletedAt: null, deletedBy: null, status: session.completedAt ? "COMPLETED" : "STARTED" },
    }),
  ]);

  return true;
}

export async function deleteInterviewSession(sessionId: string): Promise<boolean> {
  const session = await prisma.interviewSession.findUnique({
    where: { id: sessionId },
    include: { turns: { select: { videoPath: true } } },
  });
  if (!session) return false;

  // "Delete permanently" is only reachable from the Deleted view, which means
  // archiveInterviewSession has ALREADY set status to "DELETED". Treating that
  // status as "already purged" — as this guard used to — rejected the one call
  // the function exists for, so the purge silently never ran. Purged is
  // signalled by the report being gone (the same marker restoreInterviewSession
  // relies on) plus the turns having been dropped; judge on that, not on the
  // status the archive and the purge share.
  const alreadyPurged =
    session.status === "DELETED" && session.report === null && session.turns.length === 0;
  if (alreadyPurged) return false;

  const storagePaths = session.turns
    .map((turn) => turn.videoPath)
    .filter((path): path is string => Boolean(path));
  if (session.recordingPath) storagePaths.push(session.recordingPath);

  await deleteInterviewAnswerVideos(storagePaths);

  await prisma.$transaction([
    prisma.interviewTurn.deleteMany({ where: { sessionId } }),
    // deletedAt alongside the status flip so a purged interview stays in the
    // Deleted view (with its report gone) rather than reappearing in the
    // active list — the same omission that made deleted interviews show up
    // there in the first place.
    prisma.interviewInvite.updateMany({
      where: { sessionId },
      data: { status: "REVOKED", deletedAt: new Date() },
    }),
    prisma.interviewSession.update({
      where: { id: sessionId },
      data: {
        status: "DELETED",
        deletedAt: new Date(),
        report: Prisma.DbNull,
        overallScore: null,
        recordingPath: null,
        recordingContentType: null,
        recordingDurationMs: null,
      },
    }),
  ]);

  return true;
}
