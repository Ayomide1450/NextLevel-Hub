import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeInterviewSession, actorRateLimitKey, interviewConfigFromSession } from "@/lib/interview-actor";
import { checkRateLimit } from "@/lib/rate-limit";
import { findPendingTurn, getNextQuestion, hasReachedQuestionCap, nextTurnIndexAfter } from "@/lib/voice-interview-ai";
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
  const access = await authorizeInterviewSession(id);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const { session, actor } = access;

  if (session.status !== "IN_PROGRESS") {
    return NextResponse.json({ error: "This interview has already ended." }, { status: 400 });
  }

  const { allowed } = await checkRateLimit(`interview-turn:${actorRateLimitKey(actor)}`, 30, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests too quickly — please slow down." }, { status: 429 });

  const body = await request.json().catch(() => ({}));
  const turnIndex = typeof body.turnIndex === "number" ? body.turnIndex : NaN;
  if (Number.isNaN(turnIndex)) return NextResponse.json({ error: "turnIndex is required." }, { status: 400 });

  const answeredTurn = await prisma.interviewTurn.findFirst({ where: { sessionId: id, turnIndex } });
  if (!answeredTurn || !answeredTurn.answerText) {
    return NextResponse.json({ error: "That turn hasn't been answered yet." }, { status: 400 });
  }

  const allTurns = await prisma.interviewTurn.findMany({ where: { sessionId: id }, orderBy: { turnIndex: "asc" } });
  const transcript = allTurns.map((t) => ({ turnIndex: t.turnIndex, questionText: t.questionText, answerText: t.answerText }));

  if (hasReachedQuestionCap(transcript, session.targetQuestions)) {
    return NextResponse.json({ done: true });
  }

  const pendingTurn = findPendingTurn(transcript, answeredTurn.turnIndex);
  if (pendingTurn) {
    return NextResponse.json({ done: false, question: pendingTurn.questionText, turnIndex: pendingTurn.turnIndex });
  }

  if (allTurns.length > 0 && turnIndex !== allTurns[allTurns.length - 1].turnIndex) {
    return NextResponse.json({ error: "Answer the current question first." }, { status: 400 });
  }

  try {
    const result = await getNextQuestion(interviewConfigFromSession(session), transcript);

    if (result.done) return NextResponse.json({ done: true });

    const nextTurnIndex = nextTurnIndexAfter(transcript);
    const existing = await prisma.interviewTurn.findFirst({ where: { sessionId: id, turnIndex: nextTurnIndex } });
    if (existing) {
      return NextResponse.json({ done: false, question: existing.questionText, turnIndex: existing.turnIndex });
    }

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
