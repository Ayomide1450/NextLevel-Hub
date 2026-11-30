import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeInterviewSession, actorRateLimitKey } from "@/lib/interview-actor";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";

export const maxDuration = 30;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await authorizeInterviewSession(id);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const { session, actor } = access;

  if (session.status !== "IN_PROGRESS") {
    return NextResponse.json({ error: "This interview has already ended." }, { status: 400 });
  }

  const { allowed } = await checkRateLimit(`interview-answer-text:${actorRateLimitKey(actor)}`, 30, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests too quickly — please slow down." }, { status: 429 });

  const body = await request.json().catch(() => ({}));
  const turnIndex = typeof body.turnIndex === "number" ? body.turnIndex : NaN;
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!Number.isInteger(turnIndex) || turnIndex < 0) {
    return NextResponse.json({ error: "turnIndex is required." }, { status: 400 });
  }
  if (!text || text.length > 8000) {
    return NextResponse.json({ error: "Your answer must be between 1 and 8000 characters." }, { status: 400 });
  }

  try {
    const turn = await prisma.interviewTurn.findFirst({ where: { sessionId: id, turnIndex } });
    if (!turn) return NextResponse.json({ error: "That question doesn't exist on this interview." }, { status: 404 });

    await prisma.interviewTurn.update({ where: { id: turn.id }, data: { answerText: text } });
    return NextResponse.json({ answerText: text });
  } catch (err) {
    console.error("Voice interview typed answer error:", err);
    logError("api/interviews/answer-text", err);
    return NextResponse.json({ error: "Couldn't save your answer. Please try again." }, { status: 502 });
  }
}
