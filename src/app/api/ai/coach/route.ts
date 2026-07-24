import { NextResponse } from "next/server";
import { generateChatReply, isAiConfigured } from "@/lib/ai";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getUsageStatus, recordUsage } from "@/lib/usage";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";

const SYSTEM_PROMPT = `You are the AI Career Coach inside NextLevel Hub, a platform that helps people discover
and win scholarships, jobs, internships, grants, and fellowships. Be warm, specific, and practical.
Ground advice in the user's stated profile when they share it. Keep responses concise (under 200 words)
unless the user asks for something detailed like a full interview prep plan.`;

// POST /api/ai/coach — { message: string }
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`ai-coach:${userId}`, 20, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many messages too quickly — please slow down." }, { status: 429 });

  if (!isAiConfigured()) {
    return NextResponse.json({ error: "GROQ_API_KEY is not set. Add it to your .env file." }, { status: 501 });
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

  // Pull recent history for context (last 10 messages)
  const history = await prisma.aiChat.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  const orderedHistory = history.reverse();

  let reply: string;
  try {
    reply =
      (await generateChatReply([
        { role: "system", content: SYSTEM_PROMPT },
        ...orderedHistory.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
        { role: "user", content: message },
      ])) || "Sorry, I couldn't generate a response.";
  } catch (err) {
    console.error("AI Coach (Groq) error:", err);
    logError("api/ai/coach", err);
    const detail = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: `AI Coach failed: ${detail}` }, { status: 502 });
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
