import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { generateJson, isAiConfigured } from "@/lib/ai";
import { logError } from "@/lib/error-log";

const CATEGORIES = [
  "SCHOLARSHIP", "REMOTE_JOB", "INTERNSHIP", "GRANT", "FELLOWSHIP", "COMPETITION", "CONFERENCE",
  "FREE_TRAINING", "PAID_TRAINING", "UNITED_NATIONS", "LEADERSHIP_PROGRAM",
];

const SYSTEM_PROMPT = `You draft DRAFT candidate opportunity listings (scholarships, jobs, grants, fellowships,
internships) for a human reviewer to fact-check before anything goes live. You are NOT a live search engine —
you have no way to confirm current deadlines, URLs, or even whether a program is still running. Real, well-known
programs are a reasonable starting point, but every field you produce should be treated by the reviewer as
"needs verification," not as fact.

Return ONLY a JSON object of exactly this shape — a bare array is not valid here, it must be wrapped:
{ "items": [ { "title": string, "organization": string, "description": string (2-3 sentences),
  "category": one of ${CATEGORIES.join("|")}, "country": string or null, "remote": boolean, "funding": string or null }, ... ] }
Do not include a deadline or applyUrl in any item — a human will look those up and confirm them; do not guess.`;

// POST /api/admin/opportunities/generate-suggestions — { count } (STAFF+)
// AI drafts candidate listings from its own general knowledge (NOT live web
// search — this app has no web-search integration). Every draft lands with
// status "AI_DRAFT" and is never auto-published; a human must review, correct,
// and explicitly approve each one on /admin/ai-suggestions.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  if (!isAiConfigured()) {
    return NextResponse.json({ error: "GROQ_API_KEY is not set." }, { status: 503 });
  }

  const { count } = await request.json();
  const requestedCount = Math.min(Math.max(Number(count) || 5, 1), 10); // 1-10, default 5

  type Draft = {
    title: string;
    organization: string;
    description: string;
    category: string;
    country: string | null;
    remote: boolean;
    funding: string | null;
  };

  let drafts: Draft[];
  try {
    const result = await generateJson<{ items: Draft[] }>([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: `Generate ${requestedCount} draft opportunities.` },
    ]);
    drafts = Array.isArray(result?.items) ? result.items : [];
    if (drafts.length === 0) {
      throw new Error("AI response didn't include a valid items array.");
    }
  } catch (err) {
    console.error("AI opportunity suggestion error:", err);
    logError("api/admin/opportunities/generate-suggestions", err);
    return NextResponse.json({ error: "AI generation failed. Please try again." }, { status: 502 });
  }

  // Placeholder deadline (30 days out) and applyUrl — both explicitly fake,
  // flagged in the UI, and required fields on the model, so they can't be left blank.
  // The reviewer MUST replace both before approving.
  const placeholderDeadline = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  const created = await prisma.$transaction(
    drafts.map((d) =>
      prisma.opportunity.create({
        data: {
          title: d.title,
          organization: d.organization,
          description: d.description,
          category: CATEGORIES.includes(d.category) ? (d.category as never) : "REMOTE_JOB",
          country: d.country,
          remote: Boolean(d.remote),
          funding: d.funding,
          deadline: placeholderDeadline,
          applyUrl: "https://REPLACE-ME-verify-this-url.example.com",
          status: "AI_DRAFT",
        },
      })
    )
  );

  return NextResponse.json({ created: created.length });
}
