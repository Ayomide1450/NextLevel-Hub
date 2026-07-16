import { NextResponse } from "next/server";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { generateChatReply, isAiConfigured } from "@/lib/ai";
import { logError } from "@/lib/error-log";

const SYSTEM_PROMPT = `You help an admin turn pasted, copied-from-elsewhere opportunity text into an
original-sounding, well-structured listing description for a job/scholarship platform.

Rules:
- Rewrite the wording, sentence structure, and paragraph order so it reads as freshly written,
  NOT a close paraphrase of the input — but never change or invent facts (dates, amounts, eligibility,
  organization names must stay exactly accurate to what was given).
- Use **bold** around the genuinely important facts a reader would scan for (deadline, funding amount,
  eligibility, what's provided) — not everything, just the few things worth catching the eye.
- Use *italic* sparingly, only for a subtitle-style opening line if natural.
- Use "- " bullet points for any list of requirements/benefits if the source has one.
- 2-4 short paragraphs plus bullets where useful. No markdown headers, no code blocks.
- Return ONLY the rewritten description text — no preamble, no explanation.`;

// POST /api/admin/opportunities/rewrite-description — { text } (STAFF+)
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  if (!isAiConfigured()) {
    return NextResponse.json({ error: "GROQ_API_KEY is not set." }, { status: 503 });
  }

  const { text } = await request.json();
  if (!text || typeof text !== "string" || text.trim().length < 20) {
    return NextResponse.json({ error: "Paste at least a sentence or two to rewrite." }, { status: 400 });
  }

  try {
    const rewritten = await generateChatReply([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: text },
    ]);
    return NextResponse.json({ rewritten });
  } catch (err) {
    console.error("Description rewrite error:", err);
    logError("api/admin/opportunities/rewrite-description", err);
    return NextResponse.json({ error: "AI rewrite failed. Please try again." }, { status: 502 });
  }
}
