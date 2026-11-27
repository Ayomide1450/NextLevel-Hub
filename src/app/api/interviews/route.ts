import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { getUsageStatus, recordUsage } from "@/lib/usage";
import { isSpeechToTextConfigured } from "@/lib/speech-to-text";
import { isValidVoice, DEFAULT_VOICE } from "@/lib/tts-voices";
import { isInterviewTypeSupported, startInterview } from "@/lib/voice-interview-ai";
import { logError } from "@/lib/error-log";
import type { InterviewType } from "@prisma/client";

export const maxDuration = 60;

const VALID_TYPES: InterviewType[] = [
  "HR",
  "BEHAVIOURAL",
  "TECHNICAL",
  "CASE_STUDY",
  "SCHOLARSHIP",
  "UNIVERSITY_ADMISSION",
  "VISA",
  "CUSTOM_FROM_JD",
  "CUSTOM_FROM_CV",
];
const VALID_QUESTION_COUNTS = [4, 6, 8];

// GET /api/interviews — the signed-in user's interview history, for the
// AI Voice Interview dashboard.
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sessions = await prisma.interviewSession.findMany({
    where: { userId, status: { not: "DELETED" } },
    orderBy: { startedAt: "desc" },
    select: {
      id: true, type: true, role: true, status: true, overallScore: true, startedAt: true, completedAt: true,
      // Distinguishes a recruiter-requested screening from ordinary
      // self-practice in the history list — see the [id] route's own
      // comment for why this matters to the candidate.
      application: { select: { opportunity: { select: { title: true, organization: true } } } },
    },
  });

  return NextResponse.json({ sessions });
}

// POST /api/interviews — { type, role?, industry?, experienceLevel?, difficulty?, targetQuestions? }
// Starts a new interview session: creates the InterviewSession row plus its
// opening question (turn 0), via the stateless voice-interview-ai engine.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`interview-start:${userId}`, 5, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests too quickly — please slow down." }, { status: 429 });

  if (!isSpeechToTextConfigured()) {
    return NextResponse.json({ error: "Voice Interview isn't configured yet (missing GROQ_API_KEY)." }, { status: 501 });
  }

  const body = await request.json().catch(() => ({}));
  const type = body.type as InterviewType;
  if (!VALID_TYPES.includes(type)) {
    return NextResponse.json({ error: "A valid interview type is required." }, { status: 400 });
  }
  if (!isInterviewTypeSupported(type)) {
    return NextResponse.json({ error: "That interview type isn't available yet — try HR / General Screening." }, { status: 400 });
  }

  const targetQuestions = VALID_QUESTION_COUNTS.includes(body.targetQuestions) ? body.targetQuestions : 6;
  const role: string | null = typeof body.role === "string" && body.role.trim() ? body.role.trim().slice(0, 200) : null;
  const industry: string | null = typeof body.industry === "string" && body.industry.trim() ? body.industry.trim().slice(0, 200) : null;
  const experienceLevel: string | null = ["entry", "mid", "senior"].includes(body.experienceLevel) ? body.experienceLevel : null;
  const difficulty: string | null = ["easy", "medium", "hard"].includes(body.difficulty) ? body.difficulty : null;
  const voice: string = typeof body.voice === "string" && isValidVoice(body.voice) ? body.voice : DEFAULT_VOICE;

  // Checked BEFORE the AI call and recorded only AFTER it succeeds — a
  // failed opening-question generation must not cost the user their weekly
  // slot (same split-check/record reasoning as the resume analyzer route).
  const usage = await getUsageStatus(userId, "VOICE_INTERVIEW");
  if (!usage.allowed) {
    return NextResponse.json(
      {
        error: `You've used your free voice interview for this week. Upgrade to Premium for unlimited interviews, or try again after ${usage.resetsAt?.toLocaleString()}.`,
        limitReached: true,
        resetsAt: usage.resetsAt,
      },
      { status: 429 }
    );
  }

  try {
    const openingQuestion = await startInterview({ type, role, industry, experienceLevel, difficulty, targetQuestions });

    const session = await prisma.interviewSession.create({
      data: {
        userId,
        type,
        role,
        industry,
        experienceLevel,
        difficulty,
        targetQuestions,
        voice,
        turns: { create: { turnIndex: 0, questionText: openingQuestion } },
      },
    });

    await recordUsage(userId, "VOICE_INTERVIEW");

    return NextResponse.json({ id: session.id }, { status: 201 });
  } catch (err) {
    console.error("Voice interview start error:", err);
    logError("api/interviews POST", err);
    return NextResponse.json({ error: "Couldn't start the interview. Please try again." }, { status: 502 });
  }
}
