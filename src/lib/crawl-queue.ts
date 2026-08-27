import { prisma } from "@/lib/prisma";
import { generateJson, isAiConfigured } from "@/lib/ai";
import { logError } from "@/lib/error-log";
import { validateExternalUrl } from "@/lib/validate-external-url";
import { hashContent } from "@/lib/content-hash";
import { findMatchingOpportunity } from "@/lib/opportunity-dedup";
import { diffOpportunityFields } from "@/lib/opportunity-change-diff";
import {
  OPPORTUNITY_CATEGORIES,
  isDraftComplete,
  resolveCategory,
  normalizeTags,
  resolveFreshness,
  resolveDeadline,
  type ExtractedDraft,
} from "@/lib/opportunity-import";

const CATEGORIES = OPPORTUNITY_CATEGORIES;

// Same system prompt/reasoning as generate-suggestions-live — this module is
// the other half of the Crawl4AI pipeline: scripts/crawl.py only crawls and
// stores raw Markdown, it does NOT call any AI itself. This is what turns
// that queued content into reviewable AI_DRAFT opportunities (or applies a
// detected change to an existing one — see processCrawlQueueBatch below).
// Extraction requirements — never invent a fact not present in the source —
// are enforced by this prompt AND by the required-field filter, a
// deadline/URL parser that only ever accepts well-formed values, and a
// freshness classifier that defaults to "send to review" rather than
// "assume current" whenever the model itself isn't sure.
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

FRESHNESS: set "freshness" to "EXPIRED" if the content clearly indicates this opportunity is closed, expired, or
from a past cycle that has ended — do not include it just because it reads well. Set "freshness" to "CURRENT" only
when you're confident it's still open. If you genuinely cannot tell whether it's still open, set "freshness" to
"UNCLEAR" rather than guessing either way — an unclear listing still gets returned (for a human to decide), it is
never silently dropped or silently assumed open.

deadline: an ISO date (YYYY-MM-DD) if the source states one, or an empty string if it doesn't ("rolling deadline",
"open until filled", or simply not stated) — never invent a date.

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
  "applyUrl": string, "tags": string[], "deadline": string, "freshness": "CURRENT" | "EXPIRED" | "UNCLEAR"
}, ... ] }
A page that isn't actually about a real opportunity (e.g. a homepage, a contact page) should yield an empty array.`;

type Draft = ExtractedDraft;

export type CrawlQueueBatchResult = {
  processed: number;
  itemsNew: number;
  itemsUpdated: number;
  itemsDuplicate: number;
  itemsExpired: number;
  itemsFailed: number;
  itemsNeedsReview: number;
};

/**
 * Processes a bounded batch of unprocessed RawCrawlResult rows: AI-extract,
 * classify freshness, hash-compare against anything already imported from
 * the same page, and either create a new AI_DRAFT opportunity, apply an
 * in-place update to a not-yet-published draft, flag a pending change on an
 * already-PUBLISHED opportunity for admin review, or skip a genuine
 * duplicate/expired listing. Called from both the manual admin route
 * (POST /api/admin/process-crawl-queue) and the daily synthetic-checks cron
 * piggyback — see that route for why this isn't its own Vercel Cron entry
 * (Hobby plan caps a project at 2).
 *
 * batchSize is a ceiling on how many rows to FETCH, not a promise to
 * process all of them — Vercel Hobby hard-caps every function at 60s
 * regardless of maxDuration, and per-item AI latency varies enough (a
 * provider fallback chain, a slow model, a large page) that a fixed batch
 * size alone isn't safe (this exact route timed out in production at 15 —
 * see handoff.md Round 37). TIME_BUDGET_MS below is what actually protects
 * the deadline: the loop stops picking up new items once it's spent, and
 * whatever's left just waits for the next MANUAL click or CRON tick —
 * RawCrawlResult rows are never lost, only deferred.
 */
const TIME_BUDGET_MS = 45_000; // leaves ~15s headroom under the 60s Hobby ceiling for the final CrawlRun write + response serialization

type QueueItem = {
  id: string;
  sourceUrl: string;
  sourceName: string;
  markdown: string;
  contentHash: string | null;
  source?: { extractionHints: string | null } | null;
};

/**
 * Extracts + imports a single already-stored RawCrawlResult row. Shared by
 * the batch loop below (nightly/cron/manual "process queue") and the ad-hoc
 * single-URL crawl (src/lib/adhoc-crawl.ts) — an admin-pasted URL goes
 * through this exact same rewrite/dedup/change-detection logic, just without
 * waiting for the next batch to reach it. Mutates `stats` in place.
 */
export async function processOneRawCrawlResult(item: QueueItem, stats: CrawlQueueBatchResult): Promise<void> {
  // Models don't reliably know today's real-world date on their own (their
  // internal sense of "now" skews toward their training cutoff) — telling it
  // explicitly is what makes "is this still open" reasoning about crawled
  // content actually correct, instead of silently defaulting to whatever the
  // model's training data considered current.
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });

  stats.processed++;
  let outcome: string = "FAILED";

  try {
      const hints = item.source?.extractionHints ? `\n\nExtraction hints for this source: ${item.source.extractionHints}` : "";
      const result = await generateJson<{ items: Draft[] }>([
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Today's real date is ${today}. Source: ${item.sourceName} (${item.sourceUrl})${hints}\n\nContent:\n${item.markdown.slice(0, 12000)}` },
      ]);
      const drafts = (Array.isArray(result?.items) ? result.items : []).filter(isDraftComplete);
      const contentHash = item.contentHash || hashContent(item.markdown);

      if (drafts.length === 0) {
        // Either genuinely not an opportunity page, or everything on it
        // read as expired — either way there's nothing to import.
        outcome = "NO_CONTENT";
      }

      let matchedOpportunityId: string | null = null;

      for (const d of drafts) {
        const freshness = resolveFreshness(d.freshness);
        if (freshness === "UNCLEAR") stats.itemsNeedsReview++;

        if (freshness === "EXPIRED") {
          outcome = outcome === "FAILED" || outcome === "NO_CONTENT" ? "EXPIRED" : outcome;
          stats.itemsExpired++;
          continue;
        }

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
        const deadline = resolveDeadline(d.deadline);
        const freshnessFlag = freshness === "UNCLEAR" ? "UNCLEAR" : null;

        const match = await findMatchingOpportunity({ title: d.title, organization: d.organization, sourceUrl: item.sourceUrl, applyUrl });

        if (!match) {
          const created = await prisma.opportunity.create({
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
              deadline,
              applicationMethod: "EXTERNAL",
              applyUrl,
              tags,
              status: "AI_DRAFT",
              sourceUrl: item.sourceUrl,
              sourceName: item.sourceName,
              importedAt: new Date(),
              lastCheckedAt: new Date(),
              rawCrawlResultId: item.id,
              sourceContentHash: contentHash,
              freshnessFlag,
            },
          });
          matchedOpportunityId = created.id;
          outcome = "NEW";
          stats.itemsNew++;
          continue;
        }

        matchedOpportunityId = match.opportunityId;
        const existing = await prisma.opportunity.findUnique({
          where: { id: match.opportunityId },
          select: { status: true, deadline: true, eligibility: true, benefits: true, description: true, documentsNeeded: true, applyUrl: true, sourceContentHash: true },
        });
        if (!existing) continue; // matched id vanished between the query and here — nothing to do

        if (existing.sourceContentHash && existing.sourceContentHash === contentHash) {
          // Exact same content as last time we checked this page — nothing changed.
          await prisma.opportunity.update({ where: { id: match.opportunityId }, data: { lastCheckedAt: new Date() } });
          outcome = outcome === "FAILED" || outcome === "NO_CONTENT" ? "DUPLICATE" : outcome;
          stats.itemsDuplicate++;
          continue;
        }

        const changes = diffOpportunityFields(
          {
            deadline: existing.deadline ? existing.deadline.toISOString() : null,
            eligibility: existing.eligibility,
            benefits: existing.benefits,
            description: existing.description,
            documentsNeeded: existing.documentsNeeded,
            applyUrl: existing.applyUrl,
          },
          {
            deadline: deadline ? deadline.toISOString() : null,
            eligibility: d.eligibility,
            benefits: d.benefits,
            description: d.description,
            documentsNeeded: d.documentsNeeded,
            applyUrl,
          }
        );

        if (changes.length === 0) {
          // Hash differs (e.g. a title tweak or whitespace change on the
          // source page) but nothing we actually track changed.
          await prisma.opportunity.update({ where: { id: match.opportunityId }, data: { lastCheckedAt: new Date(), sourceContentHash: contentHash } });
          outcome = outcome === "FAILED" || outcome === "NO_CONTENT" ? "DUPLICATE" : outcome;
          stats.itemsDuplicate++;
          continue;
        }

        if (existing.status === "PUBLISHED") {
          // Never silently change a live opportunity — log the diff and
          // flag it; an admin applies (or dismisses) it explicitly via the
          // review UI. See OpportunityChange / hasPendingSourceChanges.
          await prisma.$transaction([
            prisma.opportunityChange.createMany({
              data: changes.map((c) => ({ opportunityId: match.opportunityId, field: c.field, oldValue: c.oldValue, newValue: c.newValue, rawCrawlResultId: item.id })),
            }),
            prisma.opportunity.update({
              where: { id: match.opportunityId },
              data: { lastCheckedAt: new Date(), sourceContentHash: contentHash, hasPendingSourceChanges: true, freshnessFlag },
            }),
          ]);
        } else {
          // Not live yet (still AI_DRAFT/PENDING/REJECTED) — safe to update in place, nothing public to protect.
          await prisma.opportunity.update({
            where: { id: match.opportunityId },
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
              deadline,
              applyUrl,
              tags,
              lastCheckedAt: new Date(),
              sourceContentHash: contentHash,
              freshnessFlag,
            },
          });
        }
        outcome = "UPDATED";
        stats.itemsUpdated++;
      }

      await prisma.rawCrawlResult.update({ where: { id: item.id }, data: { processed: true, outcome, contentHash, matchedOpportunityId } });
    } catch (err) {
      console.error(`Crawl-queue processing failed for ${item.sourceName}:`, err);
      logError("crawl-queue:processCrawlQueueBatch", err);
      stats.itemsFailed++;
      // One bad item shouldn't stop the whole batch — mark it processed
      // anyway so it doesn't get retried forever, and move on.
      await prisma.rawCrawlResult.update({ where: { id: item.id }, data: { processed: true, outcome: "FAILED" } }).catch(() => {});
  }
}

export async function processCrawlQueueBatch(trigger: "MANUAL" | "CRON", batchSize = trigger === "MANUAL" ? 15 : 6): Promise<CrawlQueueBatchResult> {
  const loopStartedAt = Date.now();
  const startedAt = new Date();
  const stats: CrawlQueueBatchResult = { processed: 0, itemsNew: 0, itemsUpdated: 0, itemsDuplicate: 0, itemsExpired: 0, itemsFailed: 0, itemsNeedsReview: 0 };

  if (!isAiConfigured()) return stats;

  const queue = await prisma.rawCrawlResult.findMany({
    where: { processed: false },
    take: batchSize,
    orderBy: { crawledAt: "asc" },
    include: { source: { select: { extractionHints: true } } },
  });
  if (queue.length === 0) return stats;

  for (const item of queue) {
    if (Date.now() - loopStartedAt > TIME_BUDGET_MS) break; // out of time budget — remaining rows stay unprocessed, picked up next run
    await processOneRawCrawlResult(item, stats);
  }

  await prisma.crawlRun.create({
    data: {
      phase: "EXTRACT",
      trigger,
      startedAt,
      finishedAt: new Date(),
      itemsNew: stats.itemsNew,
      itemsUpdated: stats.itemsUpdated,
      itemsDuplicate: stats.itemsDuplicate,
      itemsExpired: stats.itemsExpired,
      itemsFailed: stats.itemsFailed,
      itemsNeedsReview: stats.itemsNeedsReview,
    },
  });

  return stats;
}
