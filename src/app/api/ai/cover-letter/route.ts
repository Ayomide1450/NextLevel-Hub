import { NextResponse } from "next/server";
import { generateChatReply, isAiConfigured } from "@/lib/ai";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getUsageStatus, recordUsage } from "@/lib/usage";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";

// POST /api/ai/cover-letter — { resumeText, jobDescription, tone, opportunityId? }
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed: burstAllowed } = await checkRateLimit(`ai-cover-letter:${userId}`, 10, 10 * 60 * 1000);
  if (!burstAllowed) return NextResponse.json({ error: "Too many requests too quickly — please slow down." }, { status: 429 });

  const usage = await getUsageStatus(userId, "COVER_LETTER");
  if (!usage.allowed) {
    return NextResponse.json(
      {
        error: `You've used all ${usage.limit} free cover letters for today. Upgrade to Premium for unlimited access, or try again after ${usage.resetsAt?.toLocaleString()}.`,
        limitReached: true,
        resetsAt: usage.resetsAt,
      },
      { status: 429 }
    );
  }

  if (!isAiConfigured()) {
    return NextResponse.json({ error: "GROQ_API_KEY is not set. Add it to your .env file." }, { status: 501 });
  }

  const { resumeText, jobDescription, tone = "Confident", opportunityId } = await request.json();
  if (!jobDescription) {
    return NextResponse.json({ error: "jobDescription is required" }, { status: 400 });
  }

  let content: string;
  try {
    content = await generateChatReply([
      {
        role: "system",
        content: `You write tailored, specific cover letters — never generic filler. Tone: ${tone}. Output only the letter body, no subject line, no markdown.`,
      },
      {
        role: "user",
        content: `Job description / opportunity:\n${jobDescription}\n\nApplicant background:\n${resumeText || "No resume provided — write a strong general letter based on the job description alone."}`,
      },
    ]);
  } catch (err) {
    console.error("Cover letter generation (Groq) error:", err);
    logError("api/ai/cover-letter", err);
    return NextResponse.json({ error: "AI generation is temporarily unavailable. Please try again." }, { status: 502 });
  }

  const coverLetter = await prisma.coverLetter.create({
    data: { userId, opportunityId: opportunityId || null, content, tone },
  });
  await recordUsage(userId, "COVER_LETTER");

  return NextResponse.json(coverLetter, { status: 201 });
}
