import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { generateReport } from "@/lib/voice-interview-ai";
import { logError } from "@/lib/error-log";
import { notifyScreeningCompleted } from "@/lib/application-notify";

export const maxDuration = 60;

// POST /api/interviews/[id]/complete — ends the session, either because
// /next signaled done:true, or the user clicked "End Interview" early.
// Scores the full transcript and writes the report. No usage gate here —
// the weekly free-tier slot is charged once, at session start (POST
// /api/interviews), not again on completion.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const session = await prisma.interviewSession.findUnique({
    where: { id },
    // Only meaningful for a recruiter-requested screening (see
    // request-screening/route.ts) — a plain self-practice session has
    // neither applicationId nor requestedByRecruiterId set, so `application`
    // and `user` below just go unused for those, no extra branching needed.
    include: {
      application: { select: { opportunity: { select: { title: true } } } },
      user: { select: { name: true, email: true } },
    },
  });
  if (!session || session.userId !== userId) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (session.status !== "IN_PROGRESS") {
    return NextResponse.json({ error: "This interview has already ended." }, { status: 400 });
  }

  const { allowed } = await checkRateLimit(`interview-complete:${userId}`, 5, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests too quickly — please slow down." }, { status: 429 });

  const turns = await prisma.interviewTurn.findMany({ where: { sessionId: id }, orderBy: { turnIndex: "asc" } });
  const answeredTurns = turns.filter((t) => t.answerText);
  if (answeredTurns.length === 0) {
    return NextResponse.json({ error: "Answer at least one question before ending the interview." }, { status: 400 });
  }

  try {
    const report = await generateReport(
      {
        type: session.type,
        role: session.role,
        industry: session.industry,
        experienceLevel: session.experienceLevel,
        difficulty: session.difficulty,
        targetQuestions: session.targetQuestions,
      },
      answeredTurns.map((t) => ({ turnIndex: t.turnIndex, questionText: t.questionText, answerText: t.answerText }))
    );

    const updated = await prisma.interviewSession.update({
      where: { id },
      data: { status: "COMPLETED", completedAt: new Date(), report: report as object, overallScore: report.overallScore },
    });

    // Closes the loop on a recruiter-requested screening — without this the
    // recruiter who requested it has no signal it's done short of manually
    // reopening the applicant's card later (see notifyScreeningRequested's
    // own comment for the request-side half of this).
    if (session.requestedByRecruiterId && session.application) {
      notifyScreeningCompleted(
        session.requestedByRecruiterId,
        session.user.name || session.user.email,
        session.application.opportunity.title,
        session.applicationId!
      ).catch(() => {});
    }

    return NextResponse.json(updated);
  } catch (err) {
    console.error("Voice interview report generation error:", err);
    logError("api/interviews/complete", err);
    return NextResponse.json({ error: "Couldn't generate your report. Please try again." }, { status: 502 });
  }
}
