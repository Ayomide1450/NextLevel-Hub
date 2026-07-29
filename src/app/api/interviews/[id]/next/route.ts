import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { getNextQuestion } from "@/lib/voice-interview-ai";
import { logError } from "@/lib/error-log";

export const maxDuration = 60;

// POST /api/interviews/[id]/next — { turnIndex } (the turn that was just
// answered). Reloads the full transcript from Postgres (there is no
// in-memory session — see voice-interview-ai.ts) and asks the engine for
// the next question. If the interview is done, this does NOT generate the
// report itself — see /complete — it only signals { done: true } so the
// client can trigger that as an explicit next step.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const session = await prisma.interviewSession.findUnique({ where: { id } });
  if (!session || session.userId !== userId) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (session.status !== "IN_PROGRESS") {
    return NextResponse.json({ error: "This interview has already ended." }, { status: 400 });
  }

  const { allowed } = await checkRateLimit(`interview-turn:${userId}`, 30, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests too quickly — please slow down." }, { status: 429 });

  const body = await request.json().catch(() => ({}));
  const turnIndex = typeof body.turnIndex === "number" ? body.turnIndex : NaN;
  if (Number.isNaN(turnIndex)) return NextResponse.json({ error: "turnIndex is required." }, { status: 400 });

  const answeredTurn = await prisma.interviewTurn.findFirst({ where: { sessionId: id, turnIndex } });
  if (!answeredTurn || !answeredTurn.answerText) {
    return NextResponse.json({ error: "That turn hasn't been answered yet." }, { status: 400 });
  }

  const allTurns = await prisma.interviewTurn.findMany({ where: { sessionId: id }, orderBy: { turnIndex: "asc" } });

  try {
    const result = await getNextQuestion(
      {
        type: session.type,
        role: session.role,
        industry: session.industry,
        experienceLevel: session.experienceLevel,
        difficulty: session.difficulty,
        targetQuestions: session.targetQuestions,
      },
      allTurns.map((t) => ({ turnIndex: t.turnIndex, questionText: t.questionText, answerText: t.answerText }))
    );

    if (result.done) return NextResponse.json({ done: true });

    const nextTurnIndex = allTurns[allTurns.length - 1].turnIndex + 1;
    await prisma.interviewTurn.create({
      data: { sessionId: id, turnIndex: nextTurnIndex, questionText: result.question },
    });

    return NextResponse.json({ done: false, question: result.question, turnIndex: nextTurnIndex });
  } catch (err) {
    console.error("Voice interview next-question error:", err);
    logError("api/interviews/next", err);
    return NextResponse.json({ error: "Couldn't generate the next question. Please try again." }, { status: 502 });
  }
}
