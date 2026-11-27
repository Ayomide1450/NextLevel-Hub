import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { getInterviewAnswerVideoSignedUrl } from "@/lib/supabase";
import { getTeamContext } from "@/lib/recruiter-team";

export const maxDuration = 30;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`screening-video:${recruiterId}`, 60, 10 * 60_000);
  if (!allowed) return NextResponse.json({ error: "You're opening videos too quickly — please slow down." }, { status: 429 });

  const session = await prisma.interviewSession.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      requestedByRecruiterId: true,
      recordingPath: true,
      recordingDurationMs: true,
      application: {
        select: { opportunity: { select: { submittedBy: true, title: true, organization: true } } },
      },
      turns: {
        orderBy: { turnIndex: "asc" },
        select: { turnIndex: true, questionText: true, videoPath: true, videoDurationMs: true },
      },
    },
  });

  if (!session?.application || !session.requestedByRecruiterId || session.status === "DELETED") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const opportunityOwnerId = session.application.opportunity.submittedBy;
  const { visibleRecruiterIds } = await getTeamContext(recruiterId);
  if (
    !opportunityOwnerId ||
    !visibleRecruiterIds.includes(opportunityOwnerId) ||
    !visibleRecruiterIds.includes(session.requestedByRecruiterId)
  ) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const recordingUrl = session.recordingPath ? await getInterviewAnswerVideoSignedUrl(session.recordingPath) : null;
  const turns = await Promise.all(
    session.turns.map(async (turn) => ({
      turnIndex: turn.turnIndex,
      questionText: turn.questionText,
      videoUrl: turn.videoPath ? await getInterviewAnswerVideoSignedUrl(turn.videoPath) : null,
      videoDurationMs: turn.videoDurationMs,
    }))
  );

  return NextResponse.json({
    sessionId: session.id,
    status: session.status,
    role: session.application.opportunity.title,
    company: session.application.opportunity.organization,
    recordingUrl,
    recordingDurationMs: session.recordingDurationMs,
    turns,
  });
}
