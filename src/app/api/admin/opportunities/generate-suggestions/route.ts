import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { generateJson, isAiConfigured } from "@/lib/ai";
import { logError } from "@/lib/error-log";

const CATEGORIES = [
  "SCHOLARSHIP", "REMOTE_JOB", "JOB", "INTERNSHIP", "GRANT", "FELLOWSHIP", "COMPETITION", "CONFERENCE",
  "FREE_TRAINING", "PAID_TRAINING", "UNITED_NATIONS", "LEADERSHIP_PROGRAM",
];

const SYSTEM_PROMPT = `You draft DRAFT candidate opportunity listings (scholarships, jobs, grants, fellowships,
internships) for a human reviewer to fact-check before anything goes live. You are NOT a live search engine —
you have no way to confirm current deadlines, URLs, or even whether a program is still running. Real, well-known
programs are a reasonable starting point, but every field you produce should be treated by the reviewer as
"needs verification," not as fact.

Write COMPLETE, DETAILED content for each field below — this platform is meant to be the definitive source a
visitor needs, not a teaser that sends them elsewhere to actually learn what the opportunity is. Someone reading
only this listing should understand everything they need before deciding whether to apply.

Return ONLY a JSON object of exactly this shape — a bare array is not valid here, it must be wrapped:
{ "items": [ {
  "title": string,
  "organization": string,
  "description": string (3-5 sentences: what this opportunity IS, its purpose, and why it matters — not just a restated title),
  "eligibility": string (who can apply — countries/regions, education level, age, field of study, any other real qualifying criteria),
  "howToApply": string (the actual application process/steps, as concretely as you can),
  "documentsNeeded": string (e.g. transcript, passport copy, recommendation letters, personal statement — use "- " bullet points),
  "benefits": string (what winning/being accepted actually includes — stipend amount, travel, mentorship, certificate, etc.),
  "category": one of ${CATEGORIES.join("|")}, "country": string or null, "remote": boolean, "funding": string or null (e.g. "Fully funded", "Partial funding", "Unpaid")
}, ... ] }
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
    eligibility: string;
    howToApply: string;
    documentsNeeded: string;
    benefits: string;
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
          eligibility: d.eligibility || null,
          howToApply: d.howToApply || null,
          documentsNeeded: d.documentsNeeded || null,
          benefits: d.benefits || null,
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
