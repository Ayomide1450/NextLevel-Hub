import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { transcribeAudio } from "@/lib/speech-to-text";
import { logError } from "@/lib/error-log";

export const maxDuration = 60;

const MAX_SIZE = 10 * 1024 * 1024; // 10MB — a few minutes of compressed voice audio, generous headroom over the 5MB cap used for resume file uploads
// Matches what pickSupportedMimeType() in VoiceInterviewPanel.tsx actually
// records with — this route previously accepted any file at all under
// 10MB, unconditionally forwarding it to paid Groq Whisper inference.
// Compared against the base type only (everything before ";"): browsers
// append a codecs parameter inconsistently — iOS Safari/WebKit reports its
// MediaRecorder mimeType as "audio/mp4;codecs=mp4a.40.2" rather than the
// bare "audio/mp4", so an exact-string allowlist rejected every iPhone
// recording with a false "Unsupported audio format" error.
const ALLOWED_AUDIO_BASE_TYPES = ["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg", "audio/wav"];

// POST /api/interviews/[id]/transcribe — multipart form: "audio" (the
// recorded answer clip), "turnIndex" (which turn this answer is for).
// Transcribes it via Groq Whisper and writes the result onto that turn's
// answerText. Does NOT persist the raw audio itself (see schema.prisma
// InterviewTurn comment) — only the transcript.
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

  const formData = await request.formData();
  const audio = formData.get("audio");
  const turnIndexRaw = formData.get("turnIndex");
  const turnIndex = typeof turnIndexRaw === "string" ? parseInt(turnIndexRaw, 10) : NaN;

  if (!(audio instanceof File)) return NextResponse.json({ error: "No audio provided." }, { status: 400 });
  if (Number.isNaN(turnIndex)) return NextResponse.json({ error: "turnIndex is required." }, { status: 400 });
  if (audio.size > MAX_SIZE) return NextResponse.json({ error: "Recording is too large — 10MB max." }, { status: 400 });
  const baseType = audio.type.split(";")[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_BASE_TYPES.includes(baseType)) {
    return NextResponse.json({ error: "Unsupported audio format." }, { status: 400 });
  }

  const turn = await prisma.interviewTurn.findFirst({ where: { sessionId: id, turnIndex } });
  if (!turn) return NextResponse.json({ error: "That question doesn't exist on this interview." }, { status: 404 });

  try {
    const transcript = await transcribeAudio(audio);
    if (!transcript) {
      return NextResponse.json({ error: "Couldn't hear anything in that recording — please try again." }, { status: 422 });
    }

    await prisma.interviewTurn.update({ where: { id: turn.id }, data: { answerText: transcript } });

    return NextResponse.json({ transcript });
  } catch (err) {
    console.error("Voice interview transcription error:", err);
    logError("api/interviews/transcribe", err);
    return NextResponse.json({ error: "Couldn't transcribe that recording. Please try again." }, { status: 502 });
  }
}
