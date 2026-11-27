import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { deleteInterviewAnswerVideos } from "@/lib/supabase";

export async function deleteInterviewSession(sessionId: string): Promise<boolean> {
  const session = await prisma.interviewSession.findUnique({
    where: { id: sessionId },
    include: { turns: { select: { videoPath: true } } },
  });
  if (!session || session.status === "DELETED") return false;

  const storagePaths = session.turns
    .map((turn) => turn.videoPath)
    .filter((path): path is string => Boolean(path));
  if (session.recordingPath) storagePaths.push(session.recordingPath);

  await deleteInterviewAnswerVideos(storagePaths);

  await prisma.$transaction([
    prisma.interviewTurn.deleteMany({ where: { sessionId } }),
    prisma.interviewInvite.updateMany({
      where: { sessionId },
      data: { status: "REVOKED" },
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
