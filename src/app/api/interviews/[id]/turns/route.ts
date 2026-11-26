import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeInterviewSession, actorRateLimitKey } from "@/lib/interview-actor";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";

export const maxDuration = 30;

// POST /api/interviews/[id]/turns — { turns: [{ turnIndex, questionText, answerText }] }
//
// Persists transcript turns from a REALTIME session. On the turn-based path
// the server transcribes (/transcribe → Groq Whisper) and the transcript is
// authoritative. Here the Live API transcribes both sides inside the
// candidate's own browser session, so the text arrives from the client.
//
// That is a genuine reduction in trust and is handled, not hidden:
//   - The recorded video/audio remains the primary record, and the report
//     page already says so in as many words.
//   - Lengths are capped and the shape is validated, so a tampered client
//     can't inject unbounded text into a recruiter's report.
//   - Phase 3 adds server-side re-transcription of the uploaded answer audio
//     to flag divergence. See AI-INTERVIEW-V2-PLAN.md.
//
// Batched rather than one request per turn: a realtime conversation produces
// turns continuously, and a request per utterance would be both chatty and a
// rate-limit problem on a 15-minute interview.

const MAX_TURNS_PER_REQUEST = 50;
const MAX_QUESTION_CHARS = 4000;
const MAX_ANSWER_CHARS = 20_000; // a long spoken answer transcribes to a few thousand chars; this is headroom, not a target

function clampText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const access = await authorizeInterviewSession(id);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const { session, actor } = access;

  if (session.status !== "IN_PROGRESS") {
    return NextResponse.json({ error: "This interview has already ended." }, { status: 400 });
  }

  const { allowed } = await checkRateLimit(`interview-turns:${actorRateLimitKey(actor)}`, 120, 30 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests too quickly." }, { status: 429 });

  const body = await request.json().catch(() => ({}));
  const rawTurns: unknown[] = Array.isArray(body.turns) ? body.turns : [];

  if (rawTurns.length === 0) return NextResponse.json({ error: "No turns provided." }, { status: 400 });
  if (rawTurns.length > MAX_TURNS_PER_REQUEST) {
    return NextResponse.json({ error: "Too many turns in one request." }, { status: 400 });
  }

  const parsed: { turnIndex: number; questionText: string; answerText: string | null }[] = [];
  for (const raw of rawTurns) {
    const row = (raw ?? {}) as Record<string, unknown>;
    const turnIndex = typeof row.turnIndex === "number" ? Math.floor(row.turnIndex) : NaN;
    // A negative or absurd index would let a client scatter rows across the
    // ordering that the report and the scorer both read in sequence.
    if (Number.isNaN(turnIndex) || turnIndex < 0 || turnIndex > 500) continue;

    const questionText = clampText(row.questionText, MAX_QUESTION_CHARS);
    if (!questionText) continue; // a turn with no question isn't a turn

    parsed.push({ turnIndex, questionText, answerText: clampText(row.answerText, MAX_ANSWER_CHARS) });
  }

  if (parsed.length === 0) return NextResponse.json({ error: "No valid turns provided." }, { status: 400 });

  try {
    // Upsert per turn rather than createMany: a realtime transcript is
    // revised as it finalises (an interim answer becomes the final one), and
    // the client re-sends the same turnIndex with better text. Upserting
    // makes the endpoint idempotent under the retries that a flaky mobile
    // connection guarantees.
    for (const turn of parsed) {
      const existing = await prisma.interviewTurn.findFirst({
        where: { sessionId: id, turnIndex: turn.turnIndex },
        select: { id: true },
      });

      if (existing) {
        await prisma.interviewTurn.update({
          where: { id: existing.id },
          data: { questionText: turn.questionText, answerText: turn.answerText },
        });
      } else {
        await prisma.interviewTurn.create({
          data: {
            sessionId: id,
            turnIndex: turn.turnIndex,
            questionText: turn.questionText,
            answerText: turn.answerText,
          },
        });
      }
    }

    return NextResponse.json({ saved: parsed.length });
  } catch (err) {
    console.error("Realtime turn persistence error:", err);
    logError("api/interviews/turns", err);
    return NextResponse.json({ error: "Couldn't save the transcript." }, { status: 502 });
  }
}
