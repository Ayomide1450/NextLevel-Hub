import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { generateSpeech, isTextToSpeechConfigured } from "@/lib/text-to-speech";
import { logError } from "@/lib/error-log";

export const maxDuration = 30;

// POST /api/interviews/[id]/speak — { turnIndex }. Synthesizes that turn's
// question as AI speech and streams back a WAV clip. Deliberately takes a
// turnIndex, not raw text: the question text is looked up server-side from
// the turn that already exists on this session, so this route can't be
// used as an open text-to-speech relay for arbitrary (billable) input.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!isTextToSpeechConfigured()) {
    return NextResponse.json({ error: "Voice synthesis isn't configured." }, { status: 501 });
  }

  const session = await prisma.interviewSession.findUnique({ where: { id } });
  if (!session || session.userId !== userId) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Reuses the same bucket as transcribe/next — one question asked, spoken,
  // answered, and advanced is a handful of calls per turn, so sharing the
  // budget (30 per 10 min) is generous enough without a second counter to
  // maintain.
  const { allowed } = await checkRateLimit(`interview-turn:${userId}`, 30, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests too quickly — please slow down." }, { status: 429 });

  const body = await request.json().catch(() => ({}));
  const turnIndex = typeof body.turnIndex === "number" ? body.turnIndex : NaN;
  if (Number.isNaN(turnIndex)) return NextResponse.json({ error: "turnIndex is required." }, { status: 400 });

  const turn = await prisma.interviewTurn.findFirst({ where: { sessionId: id, turnIndex } });
  if (!turn) return NextResponse.json({ error: "That question doesn't exist on this interview." }, { status: 404 });

  try {
    const audio = await generateSpeech(turn.questionText, session.voice);
    return new NextResponse(new Uint8Array(audio), {
      headers: {
        "Content-Type": "audio/wav",
        "Cache-Control": "private, max-age=3600", // same question text is safe to re-fetch from cache if the user replays it
      },
    });
  } catch (err) {
    console.error("Voice interview TTS error:", err);
    logError("api/interviews/speak", err);
    // 502, not 500 — this is an upstream (Groq) failure, and the client
    // treats this endpoint as best-effort: it falls back to browser
    // speechSynthesis on any non-OK response, so this never strands the
    // interview even when it fires.
    return NextResponse.json({ error: "Couldn't generate speech for that question." }, { status: 502 });
  }
}
