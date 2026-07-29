import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { generateJson, isAiConfigured } from "@/lib/ai";
import { logError } from "@/lib/error-log";

const CATEGORIES = [
  "SCHOLARSHIP", "REMOTE_JOB", "JOB", "INTERNSHIP", "GRANT", "FELLOWSHIP", "COMPETITION", "CONFERENCE",
  "FREE_TRAINING", "PAID_TRAINING", "UNITED_NATIONS", "LEADERSHIP_PROGRAM",
];

// Same system prompt/reasoning as generate-suggestions-live — this route is
// the other half of the Crawl4AI pipeline: that GitHub Actions script only
// crawls and stores raw Markdown, it does NOT call any AI itself. This
// route is what turns that queued content into reviewable AI_DRAFT
// opportunities, reusing the exact same Nigeria-first, mandatory-field,
// expired-listing-aware extraction logic already built for live search.
const SYSTEM_PROMPT = `You extract candidate opportunity listings from real crawled page content for a human
reviewer to verify before anything goes live. Base every field ONLY on what's actually in the content provided —
never fill gaps with your own general knowledge, and never invent a deadline, funding amount, or fact not present
in the source text. If the content doesn't contain enough real information to form a listing, return an empty
items array rather than guessing.

AUDIENCE: This platform serves a global audience but is anchored in Nigeria first. Favor listings genuinely open
to Nigerian applicants. If eligibility clearly excludes Nigeria (e.g. "EU citizens only"), skip that item.

FRESHNESS: if the content indicates this opportunity is closed, expired, or from a past cycle that has ended,
return an empty items array — do not include it just because it reads well.

EVERY FIELD BELOW IS MANDATORY when the source actually contains that information — eligibility, howToApply,
documentsNeeded, and benefits should be filled with real specifics from the source. Leave a field blank only if
the source genuinely doesn't cover it.

Return ONLY a JSON object of this shape:
{ "items": [ {
  "title": string, "organization": string,
  "description": string (3-5 sentences in your own words: what this is, its purpose, why it matters),
  "eligibility": string, "howToApply": string, "documentsNeeded": string, "benefits": string,
  "category": one of ${CATEGORIES.join("|")}, "country": string or null, "remote": boolean, "funding": string or null
}, ... ] }
A page that isn't actually about a real opportunity (e.g. a homepage, a contact page) should yield an empty array.`;

type Draft = {
  title: string; organization: string; description: string;
  eligibility: string; howToApply: string; documentsNeeded: string; benefits: string;
  category: string; country: string | null; remote: boolean; funding: string | null;
};

// POST /api/admin/process-crawl-queue — Master+ only. Processes a bounded
// batch of unprocessed crawl results per call (not everything at once),
// same reasoning as the embeddings backfill — stays within a serverless
// function's execution time limit and avoids hammering the AI provider.
export async function POST() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  if (!isAiConfigured()) return NextResponse.json({ error: "No AI provider configured." }, { status: 503 });

  const queue = await prisma.rawCrawlResult.findMany({ where: { processed: false }, take: 5, orderBy: { crawledAt: "asc" } });
  if (queue.length === 0) return NextResponse.json({ processed: 0, created: 0, message: "Nothing in the queue." });

  let created = 0;

  // Models don't reliably know today's real-world date on their own (their
  // internal sense of "now" skews toward their training cutoff) — telling it
  // explicitly is what makes "is this still open" reasoning about crawled
  // content actually correct, instead of silently defaulting to whatever the
  // model's training data considered current.
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });

  for (const item of queue) {
    try {
      const result = await generateJson<{ items: Draft[] }>([
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Today's real date is ${today}. Source: ${item.sourceName} (${item.sourceUrl})\n\nContent:\n${item.markdown.slice(0, 12000)}` },
      ]);
      const drafts = (Array.isArray(result?.items) ? result.items : []).filter(
        (d) => d.title && d.organization && d.description && d.eligibility && d.howToApply && d.documentsNeeded && d.benefits
      );

      const placeholderDeadline = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      for (const d of drafts) {
        await prisma.opportunity.create({
          data: {
            title: d.title,
            organization: d.organization,
            description: `${d.description}\n\n- Source: ${item.sourceUrl}`,
            eligibility: d.eligibility,
            howToApply: d.howToApply,
            documentsNeeded: d.documentsNeeded,
            benefits: d.benefits,
            category: CATEGORIES.includes(d.category) ? (d.category as never) : "SCHOLARSHIP",
            country: d.country,
            remote: Boolean(d.remote),
            funding: d.funding,
            deadline: placeholderDeadline,
            applyUrl: "https://REPLACE-ME-verify-this-url.example.com",
            status: "AI_DRAFT",
          },
        });
        created++;
      }
    } catch (err) {
      console.error(`Crawl-queue processing failed for ${item.sourceName}:`, err);
      logError("api/admin/process-crawl-queue", err);
      // One bad item shouldn't stop the whole batch — mark it processed
      // anyway so it doesn't get retried forever, and move on.
    }

    await prisma.rawCrawlResult.update({ where: { id: item.id }, data: { processed: true } });
  }

  return NextResponse.json({ processed: queue.length, created });
}
