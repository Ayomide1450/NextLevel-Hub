import { NextResponse } from "next/server";
import { generateChatReply, isAiConfigured } from "@/lib/ai";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getUsageStatus, recordUsage } from "@/lib/usage";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";

const BASE_SYSTEM_PROMPT = `You are the AI Career Coach inside NextLevel Hub, a platform that helps people discover
and win scholarships, jobs, internships, grants, and fellowships. Be warm, specific, and practical.
Keep responses concise (under 200 words) unless the user asks for something detailed like a full
interview prep plan.`;

// Auto-fills the coach with what the user already told the platform (via
// onboarding/resume analysis) instead of making them repeat it in chat —
// the prompt used to say "ground advice in the user's stated profile" but
// nothing ever actually supplied one. Skills specifically come from
// Profile.skills, which is only ever populated by resume analysis (see that
// field's schema comment) — not stale/hand-edited data. Kept short and
// framed as background context the model may reference, not a transcript
// the user actually said out loud, so the coach doesn't awkwardly quote it
// back verbatim on the first message.
function buildSystemPrompt(profile: {
  fullName: string | null;
  education: string | null;
  careerInterests: string[];
  skills: string[];
  country: string | null;
} | null): string {
  if (!profile) return BASE_SYSTEM_PROMPT;
  const facts: string[] = [];
  if (profile.fullName) facts.push(`Name: ${profile.fullName}`);
  if (profile.education) facts.push(`Education: ${profile.education}`);
  if (profile.country) facts.push(`Location: ${profile.country}`);
  if (profile.careerInterests.length) facts.push(`Career interests: ${profile.careerInterests.join(", ")}`);
  if (profile.skills.length) facts.push(`Skills (from their resume analysis): ${profile.skills.join(", ")}`);
  if (facts.length === 0) return BASE_SYSTEM_PROMPT;
  return `${BASE_SYSTEM_PROMPT}

The user's known profile (use naturally where relevant, don't just recite it back; ask instead of
guessing anything not listed here):
${facts.map((f) => `- ${f}`).join("\n")}`;
}

// POST /api/ai/coach — { message: string }
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`ai-coach:${userId}`, 20, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many messages too quickly — please slow down." }, { status: 429 });

  if (!isAiConfigured()) {
    return NextResponse.json({ error: "AI Coach is temporarily unavailable — please try again later." }, { status: 501 });
  }

  const { message } = await request.json();
  if (!message) return NextResponse.json({ error: "message is required" }, { status: 400 });

  const usage = await getUsageStatus(userId, "COACH_MESSAGE");
  if (!usage.allowed) {
    return NextResponse.json(
      {
        error: `You've used all ${usage.limit} free AI messages for today. Upgrade to Premium for unlimited access, or try again after ${usage.resetsAt?.toLocaleString()}.`,
        limitReached: true,
        resetsAt: usage.resetsAt,
      },
      { status: 429 }
    );
  }

  // Pull recent history + profile for context (last 10 messages)
  const [history, profile] = await Promise.all([
    prisma.aiChat.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.profile.findUnique({
      where: { userId },
      select: { fullName: true, education: true, careerInterests: true, skills: true, country: true },
    }),
  ]);
  const orderedHistory = history.reverse();
  const systemPrompt = buildSystemPrompt(profile);

  let reply: string;
  try {
    reply =
      (await generateChatReply([
        { role: "system", content: systemPrompt },
        ...orderedHistory.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
        { role: "user", content: message },
      ])) || "Sorry, I couldn't generate a response.";
  } catch (err) {
    console.error("AI Coach (Groq) error:", err);
    logError("api/ai/coach", err);
    return NextResponse.json({ error: "AI Coach is temporarily unavailable. Please try again." }, { status: 502 });
  }

  await prisma.aiChat.create({ data: { userId, role: "user", content: message } });
  await prisma.aiChat.create({ data: { userId, role: "assistant", content: reply } });
  await recordUsage(userId, "COACH_MESSAGE");

  return NextResponse.json({ reply, usage: { used: usage.used + 1, limit: usage.limit } });
}

// GET /api/ai/coach — chat history
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const messages = await prisma.aiChat.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json(messages);
}
