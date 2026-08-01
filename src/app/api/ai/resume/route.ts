import { NextResponse } from "next/server";
import { generateJson, isAiConfigured } from "@/lib/ai";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getUsageStatus, recordUsage } from "@/lib/usage";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";
import { updateCandidateEmbedding } from "@/lib/candidate-search";

const SYSTEM_PROMPT = `You are an expert resume reviewer for NextLevel Hub. Given resume text, evaluate it
and respond with ONLY valid JSON (no markdown fences, no commentary) in exactly this shape:
{
  "score": <integer 0-100, an estimated ATS-compatibility + quality score>,
  "sections": [
    { "title": "Professional Summary", "status": "good" | "warn", "note": "<one sentence of specific feedback>" },
    { "title": "Experience", "status": "good" | "warn", "note": "..." },
    { "title": "Skills", "status": "good" | "warn", "note": "..." },
    { "title": "Formatting", "status": "good" | "warn", "note": "..." },
    { "title": "Education", "status": "good" | "warn", "note": "..." }
  ],
  "skills": [<array of specific skill strings actually found or clearly implied in the resume — e.g. "Python",
             "Project Management", "Figma", "Public Speaking". Real, specific skills only, not vague categories
             like "Technical Skills" — extract the actual named skills themselves. Empty array if none are clear.>]
}`;

type ResumeFeedback = {
  score?: number;
  sections?: { title: string; status: "good" | "warn"; note: string }[];
  skills?: string[];
};

// POST /api/ai/resume — { resumeText: string }
// NOTE: this accepts plain text for now. Wiring up real PDF/DOCX text extraction
// (e.g. via pdf-parse or mammoth) is a follow-up — see README "Next steps".
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`ai-resume:${userId}`, 10, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests too quickly — please slow down." }, { status: 429 });

  if (!isAiConfigured()) {
    return NextResponse.json({ error: "Resume analysis is temporarily unavailable — please try again later." }, { status: 501 });
  }

  const { resumeText } = await request.json();
  if (!resumeText || resumeText.trim().length < 50) {
    return NextResponse.json({ error: "Please paste at least a few sentences of resume content." }, { status: 400 });
  }

  const usage = await getUsageStatus(userId, "RESUME_ANALYSIS");
  if (!usage.allowed) {
    return NextResponse.json(
      {
        error: `You've used all ${usage.limit} free Resume Studio analyses for today. Upgrade to Premium for unlimited access, or try again after ${usage.resetsAt?.toLocaleString()}.`,
        limitReached: true,
        resetsAt: usage.resetsAt,
      },
      { status: 429 }
    );
  }

  let parsed: ResumeFeedback;
  try {
    parsed = await generateJson<ResumeFeedback>([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: resumeText },
    ]);
  } catch (err) {
    // Logging the REAL error server-side — the previous version discarded it entirely,
    // which is exactly the kind of thing that makes "it's just not working" impossible to debug.
    console.error("Resume analysis (Groq) error:", err);
    logError("api/ai/resume", err);
    // Generic message to the client — the real error (which can embed
    // upstream provider URLs, model names, or quota detail) is already
    // captured server-side via logError above.
    return NextResponse.json({ error: "AI analysis is temporarily unavailable. Please try again." }, { status: 502 });
  }
  await recordUsage(userId, "RESUME_ANALYSIS");

  const resume = await prisma.resume.create({
    data: {
      userId,
      fileUrl: "text-input", // placeholder until real file upload/storage is wired up
      atsScore: parsed.score ?? null,
      feedback: parsed,
    },
  });

  if (Array.isArray(parsed.skills) && parsed.skills.length > 0) {
    prisma.profile.upsert({
      where: { userId },
      update: { skills: parsed.skills },
      create: { userId, skills: parsed.skills },
    }).then(() => {
      // Keeps recruiter search relevance current whenever a resume refreshes
      // this candidate's skills — fire-and-forget, same as the upsert itself.
      updateCandidateEmbedding(userId).catch(() => {});
    }).catch((err) => {
      console.error("Failed to save extracted skills to profile:", err);
    });
  }

  return NextResponse.json({ id: resume.id, ...parsed });
}

// GET /api/ai/resume — this user's past analyses, most recent first.
// Powers the "Version history" list on the Resume Studio page.
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const resumes = await prisma.resume.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { id: true, atsScore: true, createdAt: true },
  });

  return NextResponse.json({ resumes });
}
