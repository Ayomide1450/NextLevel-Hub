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

AUDIENCE: This platform serves a global audience but is anchored in Nigeria first. Unless the admin's request
clearly asks for something else, prioritize opportunities that are genuinely open to Nigerian applicants —
either Nigeria-specific programs, or international/global programs that explicitly include Nigeria or "all
countries"/"all nationalities" in their eligibility. Do not suggest a program that excludes Nigerians (e.g.
"EU citizens only," "US residents only") unless the admin's request specifically asked for that region.

FRESHNESS: Prefer programs that run on a recurring annual/biennial cycle and are broadly known to still be
active in recent years, over one-off programs you're unsure have continued. If you are not reasonably confident
a program is still running, say so plainly in the description (e.g. "Note: confirm this program is still active
before publishing") rather than presenting it as current with confidence you don't have.

EVERY FIELD BELOW IS MANDATORY — do not leave eligibility, howToApply, documentsNeeded, or benefits thin,
vague, or generic. A reviewer should be able to publish your draft with only minor edits, not have to write
these sections themselves from scratch. If you genuinely don't know specifics for one of these fields for a
given program, choose a different, better-known program instead of submitting a thin draft.

Write COMPLETE, DETAILED content for each field below — this platform is meant to be the definitive source a
visitor needs, not a teaser that sends them elsewhere to actually learn what the opportunity is. Someone reading
only this listing should understand everything they need before deciding whether to apply.

Return ONLY a JSON object of exactly this shape — a bare array is not valid here, it must be wrapped:
{ "items": [ {
  "title": string, "organization": string,
  "description": string (3-5 sentences: what this opportunity IS, its purpose, and why it matters — not just a restated title),
  "eligibility": string (REQUIRED, specific — who can apply: countries/regions including whether Nigeria qualifies, education level, age, field of study),
  "howToApply": string (REQUIRED, specific — the actual application process/steps),
  "documentsNeeded": string (REQUIRED — e.g. transcript, passport copy, recommendation letters; use "- " bullet points),
  "benefits": string (REQUIRED, specific — stipend amount, travel, mentorship, certificate, whatever is actually included),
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
    // Models don't reliably know today's real-world date on their own (their
    // internal sense of "now" skews toward their training cutoff) — without
    // this, "is this program still running" freshness reasoning silently
    // defaults to whatever the model's training data considered current,
    // which is exactly how a stale/expired suggestion slips through despite
    // the FRESHNESS instruction above. Stating it explicitly here is a real
    // fix, not just another instruction alongside the rest of the prompt.
    const today = new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    const result = await generateJson<{ items: Draft[] }>([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: `Today's real date is ${today}. Generate ${requestedCount} draft opportunities that are genuinely still open or recurring as of this date.` },
    ]);
    drafts = Array.isArray(result?.items) ? result.items : [];
    // Enforce what the prompt asked for — drop any draft that's still
    // missing a field we explicitly told the AI was mandatory, rather than
    // silently letting it through as null and shipping a thin listing.
    drafts = drafts.filter((d) => d.title && d.organization && d.description && d.eligibility && d.howToApply && d.documentsNeeded && d.benefits);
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

  return NextResponse.json({
    created: created.length,
    note: created.length < requestedCount ? `Requested ${requestedCount}, but only ${created.length} had every required field filled in properly.` : undefined,
  });
}
