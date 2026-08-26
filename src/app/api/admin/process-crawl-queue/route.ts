import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { generateJson, isAiConfigured } from "@/lib/ai";
import { logError } from "@/lib/error-log";
import { validateExternalUrl } from "@/lib/validate-external-url";
import { OPPORTUNITY_CATEGORIES, isDraftComplete, resolveCategory, normalizeTags, type ExtractedDraft } from "@/lib/opportunity-import";

const CATEGORIES = OPPORTUNITY_CATEGORIES;

// Same system prompt/reasoning as generate-suggestions-live — this route is
// the other half of the Crawl4AI pipeline: that GitHub Actions script only
// crawls and stores raw Markdown, it does NOT call any AI itself. This
// route is what turns that queued content into reviewable AI_DRAFT
// opportunities. Extraction requirements — never invent a fact not present
// in the source — are enforced by this prompt AND by the required-field
// filter below; a listing missing a genuinely-required fact is dropped
// rather than filled with a guess.
const SYSTEM_PROMPT = `You extract and REWRITE candidate opportunity listings from real crawled page content for a
human reviewer to verify before anything goes live. Base every field ONLY on what's actually in the content
provided — never fill gaps with your own general knowledge, and never invent a deadline, funding amount,
eligibility rule, benefit, document, or application URL not present in the source text. If the content doesn't
contain enough real information to form a listing, return an empty items array rather than guessing.

Do NOT copy the source's sentences verbatim. Rewrite every field in clear, natural, original wording that
preserves the source's facts and meaning — restructure long paragraphs into short bullet points ("- " prefix)
for eligibility, benefits, documentsNeeded, and howToApply. This is a rewrite/restructure task, not a copy task.

AUDIENCE: This platform serves a global audience but is anchored in Nigeria first. Favor listings genuinely open
to Nigerian applicants. If eligibility clearly excludes Nigeria (e.g. "EU citizens only"), skip that item.

FRESHNESS: if the content indicates this opportunity is closed, expired, or from a past cycle that has ended,
return an empty items array — do not include it just because it reads well.

applyUrl: find the actual application/apply-now link in the source content if one is present (an absolute URL).
If no real application URL is present in the content, leave applyUrl as an empty string — never invent or guess one.

tags: 3-6 short lowercase keywords describing this opportunity (e.g. "postgraduate", "fully-funded", "africa").

EVERY FIELD BELOW IS MANDATORY when the source actually contains that information — eligibility, howToApply,
documentsNeeded, and benefits should be filled with real specifics from the source. Leave a field blank only if
the source genuinely doesn't cover it.

Return ONLY a JSON object of this shape:
{ "items": [ {
  "title": string, "organization": string,
  "description": string (3-5 sentences in your own words: what this is, its purpose, why it matters),
  "eligibility": string, "howToApply": string, "documentsNeeded": string, "benefits": string,
  "category": one of ${CATEGORIES.join("|")}, "country": string or null, "remote": boolean, "funding": string or null,
  "applyUrl": string, "tags": string[]
}, ... ] }
A page that isn't actually about a real opportunity (e.g. a homepage, a contact page) should yield an empty array.`;

type Draft = ExtractedDraft;

// POST /api/admin/process-crawl-queue — Master+ only. Processes a bounded
// batch of unprocessed crawl results per call (not everything at once),
// same reasoning as the embeddings backfill — stays within a serverless
// function's execution time limit and avoids hammering the AI provider.
export async function POST() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  if (!isAiConfigured()) return NextResponse.json({ error: "No AI provider configured." }, { status: 503 });

  const queue = await prisma.rawCrawlResult.findMany({
    where: { processed: false },
    take: 5,
    orderBy: { crawledAt: "asc" },
    include: { source: { select: { extractionHints: true } } },
  });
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
      const hints = item.source?.extractionHints ? `\n\nExtraction hints for this source: ${item.source.extractionHints}` : "";
      const result = await generateJson<{ items: Draft[] }>([
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Today's real date is ${today}. Source: ${item.sourceName} (${item.sourceUrl})${hints}\n\nContent:\n${item.markdown.slice(0, 12000)}` },
      ]);
      const drafts = (Array.isArray(result?.items) ? result.items : []).filter(isDraftComplete);

      for (const d of drafts) {
        // Never store an AI-guessed or unsafe applyUrl — if the model
        // returned nothing (no real application link found in the source)
        // or an invalid/private-network URL, leave it blank for the admin
        // to fill in during review rather than publishing a bad link.
        let applyUrl: string | null = null;
        if (d.applyUrl) {
          const check = await validateExternalUrl(d.applyUrl);
          if (check.ok) applyUrl = d.applyUrl;
        }

        const tags = normalizeTags(d.tags);

        await prisma.opportunity.create({
          data: {
            title: d.title,
            organization: d.organization,
            description: d.description,
            eligibility: d.eligibility,
            howToApply: d.howToApply,
            documentsNeeded: d.documentsNeeded,
            benefits: d.benefits,
            category: resolveCategory(d.category),
            country: d.country,
            remote: Boolean(d.remote),
            funding: d.funding,
            deadline: null, // "Not specified" — never guess a deadline; the admin sets a real one (or leaves it open) during review
            applicationMethod: "EXTERNAL",
            applyUrl,
            tags,
            status: "AI_DRAFT",
            sourceUrl: item.sourceUrl,
            sourceName: item.sourceName,
            importedAt: new Date(),
            rawCrawlResultId: item.id,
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
