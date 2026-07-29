import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { generateChatReply, isAiConfigured } from "@/lib/ai";
import { checkAndRecordUsage } from "@/lib/usage";
import { checkRateLimit } from "@/lib/rate-limit";

const SYSTEM_PROMPT = `You improve a single resume section's wording — make it more specific, achievement-focused,
and impactful (quantify results where plausible, use strong action verbs), WITHOUT inventing facts, employers,
dates, or numbers the person didn't provide. If the input is too vague to improve meaningfully without inventing
details, politely say what additional specifics would help, rather than fabricating them.
Return ONLY the improved text — no preamble, no markdown, no quotation marks around it.`;

// POST /api/resume-builder/improve — { section, text } (section is just for context in the prompt)
// Shares the RESUME_ANALYSIS usage bucket with the AI Resume Studio — both
// are resume-related AI assistance, so they draw from the same daily limit
// rather than needing a separate counter and schema change.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!isAiConfigured()) return NextResponse.json({ error: "This feature is temporarily unavailable." }, { status: 503 });

  // Usage metering caps daily count, but a Premium user has no daily cap at
  // all — this is the only real limiter standing between them and unbounded
  // concurrent Groq calls, matching the burst limit on /api/ai/resume.
  const { allowed: withinBurstLimit } = await checkRateLimit(`resume-improve:${userId}`, 10, 10 * 60 * 1000);
  if (!withinBurstLimit) return NextResponse.json({ error: "Too many requests — please slow down." }, { status: 429 });

  const usage = await checkAndRecordUsage(userId, "RESUME_ANALYSIS");
  if (!usage.allowed) {
    return NextResponse.json({ error: "Free plan limit reached for today — upgrade to Premium for unlimited AI improvements." }, { status: 429 });
  }

  const { section, text } = await request.json();
  if (!text || typeof text !== "string" || text.trim().length < 5) {
    return NextResponse.json({ error: "Write a bit more before asking AI to improve it." }, { status: 400 });
  }

  const improved = await generateChatReply([
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: `Section: ${section || "resume text"}\n\nCurrent text:\n${text}` },
  ]);

  return NextResponse.json({ improved });
}
