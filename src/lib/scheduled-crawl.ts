import { prisma } from "@/lib/prisma";
import { isAiConfigured } from "@/lib/ai";
import { fetchPageMarkdown } from "@/lib/crawl-fetch";
import { parseFeed } from "@/lib/rss";
import { validateExternalUrl } from "@/lib/validate-external-url";
import { hashContent } from "@/lib/content-hash";
import { processOneRawCrawlResult, type CrawlQueueBatchResult } from "@/lib/crawl-queue";
import { logError } from "@/lib/error-log";

/**
 * Scheduled OpportunitySource crawl — the self-updating listing pipeline.
 *
 * Why this shape (read before changing the scheduler):
 * The original nightly crawler ran as scripts/crawl.py under
 * .github/workflows/crawl.yml. GitHub's free-minute quota was silently
 * exhausted for 9+ consecutive nights — runs "succeeded" in 2-5 seconds
 * with zero steps executed — and nothing noticed until 17 of 37 published
 * opportunities' deadlines had quietly expired. The whole thing was
 * deleted rather than debugged at the time. This replacement therefore
 * depends on ZERO GitHub Actions minutes.
 *
 * This version has three deliberate properties:
 *  1. Runs as a piggyback inside the existing daily synthetic-checks
 *     Vercel cron (src/app/api/cron/synthetic-checks/route.ts) — Vercel
 *     Hobby's plan allows exactly 2 cron jobs and both slots are taken, so
 *     a new entry would fail the deploy. The route is ALSO pinged hourly
 *     by an external cron-job.org health-check (one-time setup, see
 *     CRON-JOB-ORG-SETUP.md), so "due" sources actually get picked up
 *     within an hour of becoming due — cadence is enforced by each
 *     source's own crawlFrequencyHours due-check, not by the trigger.
 *  2. Hard time budget: this shares a ≤60s serverless function with 7
 *     other backfills and the health checks themselves. Default 22s,
 *     checked between every source and every feed item — when the budget
 *     runs out the remaining sources simply stay due for the next run
 *     (lastCrawledAt is only bumped for sources actually attempted).
 *  3. Fail-soft everywhere: one dead source, one malformed feed, one AI
 *     error → logged, counted in CrawlRun, next source still runs. The
 *     scheduler must never be the thing that needs an operator.
 *
 * Auto-publish: a source's rows publish directly ONLY when the source has
 * autoPublish=true AND every gate in crawl-queue.ts passes (freshness
 * CURRENT, deadline not past, applyUrl SSRF-validated, dedup clean).
 * Everything else lands in the AI_DRAFT review queue as before. See the
 * schema comment on OpportunitySource.autoPublish for the policy.
 */
const DEFAULT_BUDGET_MS = 22_000;
const DEFAULT_MAX_SOURCES = 4;
// An RSS feed item already crawled within this window is skipped — feeds
// re-list the same entries on every poll, and without this each source
// would re-fetch (and re-pay for AI extraction on) its entire feed on
// every due run.
const RSS_RECENT_ITEM_MS = 24 * 60 * 60 * 1000;
// New item pages fetched per RSS source per run. Two keeps each run's
// AI-extraction cost bounded (each item is a full page fetch + one
// extraction call) while still draining a fresh feed within a day of
// hourly runs.
const RSS_NEW_ITEMS_PER_RUN = 2;

export type ScheduledCrawlResult = {
  sourcesDue: number;
  sourcesAttempted: number;
  sourcesSucceeded: number;
  sourcesFailed: number;
  rssItemsFetched: number;
  budgetExhausted: boolean;
  stats: CrawlQueueBatchResult;
};

function emptyStats(): CrawlQueueBatchResult {
  return { processed: 0, itemsNew: 0, itemsUpdated: 0, itemsDuplicate: 0, itemsExpired: 0, itemsFailed: 0, itemsNeedsReview: 0, itemsAutoPublished: 0 };
}

async function fetchFeed(url: string): Promise<string | null> {
  const check = await validateExternalUrl(url);
  if (!check.ok) return null;
  try {
    const res = await fetch(url, {
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        Accept: "application/rss+xml,application/atom+xml,application/xml,text/xml,text/html;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function storeAndExtract(opts: {
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  markdown: string;
  extractionHints: string | null;
  autoPublish: boolean;
  stats: CrawlQueueBatchResult;
}): Promise<void> {
  const rawResult = await prisma.rawCrawlResult.create({
    data: {
      sourceName: opts.sourceName,
      sourceUrl: opts.sourceUrl,
      markdown: opts.markdown,
      contentHash: hashContent(opts.markdown),
      sourceId: opts.sourceId,
    },
  });
  await processOneRawCrawlResult(
    {
      id: rawResult.id,
      sourceUrl: rawResult.sourceUrl,
      sourceName: rawResult.sourceName,
      markdown: rawResult.markdown,
      contentHash: rawResult.contentHash,
      source: { extractionHints: opts.extractionHints },
      autoPublish: opts.autoPublish,
    },
    opts.stats
  );
}

async function crawlRssSource(
  source: { id: string; name: string; url: string; extractionHints: string | null; crawlFrequencyHours: number; autoPublish: boolean },
  stats: CrawlQueueBatchResult,
  deadlineAt: number
): Promise<{ ok: boolean; itemsFetched: number; budgetExhausted: boolean }> {
  const xml = await fetchFeed(source.url);
  if (!xml) return { ok: false, itemsFetched: 0, budgetExhausted: false };

  const items = parseFeed(xml);
  if (items.length === 0) {
    // Unparseable feed (or a feed that's actually an HTML page at the
    // feed URL) — fall back to fetching the URL as a plain HTML source,
    // which is exactly what method:"HTML" would have done. The source
    // still makes progress instead of failing every run forever.
    const fetched = await fetchPageMarkdown(source.url);
    if (!fetched.ok) return { ok: false, itemsFetched: 0, budgetExhausted: false };
    await storeAndExtract({ sourceId: source.id, sourceName: source.name, sourceUrl: source.url, markdown: fetched.markdown, extractionHints: source.extractionHints, autoPublish: source.autoPublish, stats });
    return { ok: true, itemsFetched: 1, budgetExhausted: false };
  }

  let fetchedCount = 0;
  for (const item of items) {
    if (fetchedCount >= RSS_NEW_ITEMS_PER_RUN) break;
    if (Date.now() >= deadlineAt) return { ok: true, itemsFetched: fetchedCount, budgetExhausted: true };

    // Skip links already crawled recently (feeds re-list entries every
    // poll) — window keyed off the per-source frequency so an hourly
    // source re-checks sooner than a daily one.
    const windowMs = Math.max(source.crawlFrequencyHours, 1) * 3600 * 1000;
    const recent = await prisma.rawCrawlResult.findFirst({
      where: { sourceUrl: item.link, crawledAt: { gte: new Date(Date.now() - windowMs) } },
      select: { id: true },
    });
    if (recent) continue;

    const fetched = await fetchPageMarkdown(item.link);
    if (!fetched.ok) {
      stats.itemsFailed++;
      continue;
    }
    await storeAndExtract({ sourceId: source.id, sourceName: source.name, sourceUrl: item.link, markdown: fetched.markdown, extractionHints: source.extractionHints, autoPublish: source.autoPublish, stats });
    fetchedCount++;
  }

  return { ok: true, itemsFetched: fetchedCount, budgetExhausted: false };
}

/**
 * Crawls every due active source (lastCrawledAt + crawlFrequencyHours ≤
 * now), oldest-first so nothing starves, within the time budget. Returns
 * null (a clean no-op) when no AI provider is configured — extraction is
 * the whole point and the pipeline has nowhere to go without it.
 *
 * Safe to trigger from any number of overlapping callers (hourly ping +
 * daily cron): worst case is a duplicate fetch whose content hash then
 * dedupes as a no-op inside processOneRawCrawlResult.
 */
export async function runDueSourceCrawl(
  options?: { budgetMs?: number; maxSources?: number }
): Promise<ScheduledCrawlResult | null> {
  if (!isAiConfigured()) return null;

  const budgetMs = options?.budgetMs ?? DEFAULT_BUDGET_MS;
  const maxSources = options?.maxSources ?? DEFAULT_MAX_SOURCES;
  const startedAt = Date.now();
  const deadlineAt = startedAt + budgetMs;
  const stats = emptyStats();

  const now = Date.now();
  const active = await prisma.opportunitySource.findMany({ where: { isActive: true } });
  const due = active
    .filter((s) => !s.lastCrawledAt || s.lastCrawledAt.getTime() + s.crawlFrequencyHours * 3600 * 1000 <= now)
    .sort((a, b) => (a.lastCrawledAt?.getTime() ?? 0) - (b.lastCrawledAt?.getTime() ?? 0));

  const summary: ScheduledCrawlResult = {
    sourcesDue: due.length,
    sourcesAttempted: 0,
    sourcesSucceeded: 0,
    sourcesFailed: 0,
    rssItemsFetched: 0,
    budgetExhausted: false,
    stats,
  };

  const batch = due.slice(0, maxSources);
  for (const source of batch) {
    if (Date.now() >= deadlineAt) {
      summary.budgetExhausted = true;
      break;
    }

    summary.sourcesAttempted++;
    let ok = false;
    try {
      if (source.method === "RSS") {
        const rssResult = await crawlRssSource(source, stats, deadlineAt);
        ok = rssResult.ok;
        summary.rssItemsFetched += rssResult.itemsFetched;
        if (rssResult.budgetExhausted) summary.budgetExhausted = true;
      } else {
        // HTML today; SITEMAP/API/STRUCTURED_DATA (and anything future)
        // degrade to the same plain page fetch rather than failing — the
        // schema allows those methods ahead of their implementations.
        const fetched = await fetchPageMarkdown(source.url);
        if (fetched.ok) {
          await storeAndExtract({ sourceId: source.id, sourceName: source.name, sourceUrl: source.url, markdown: fetched.markdown, extractionHints: source.extractionHints, autoPublish: source.autoPublish, stats });
          ok = true;
        } else {
          console.warn(`[scheduled-crawl] ${source.name}: ${fetched.error}`);
        }
      }
    } catch (err) {
      console.error(`[scheduled-crawl] ${source.name} threw:`, err);
      logError("scheduled-crawl:source", err);
    }

    // Bump in finally-semantics: even a failed attempt must move the
    // source's due-clock, or a permanently dead source would eat a budget
    // slot on every run forever instead of being retried at its own
    // configured frequency. The failure itself is visible in CrawlRun.
    await prisma.opportunitySource
      .update({ where: { id: source.id }, data: { lastCrawledAt: new Date() } })
      .catch(() => {});

    if (ok) summary.sourcesSucceeded++;
    else summary.sourcesFailed++;
  }

  // CrawlRun history for /admin/crawler-monitoring — only written when
  // there was actual work, so hourly triggers with nothing due don't flood
  // the history with empty rows. FETCH = this loop; EXTRACT = what the AI
  // pipeline did with what we fetched.
  if (summary.sourcesAttempted > 0) {
    await prisma.crawlRun
      .create({
        data: {
          phase: "FETCH",
          trigger: "CRON",
          startedAt: new Date(startedAt),
          finishedAt: new Date(),
          sourcesAttempted: summary.sourcesAttempted,
          sourcesSucceeded: summary.sourcesSucceeded,
          sourcesFailed: summary.sourcesFailed,
        },
      })
      .catch(() => {});
  }
  if (stats.processed > 0) {
    await prisma.crawlRun
      .create({
        data: {
          phase: "EXTRACT",
          trigger: "CRON",
          startedAt: new Date(startedAt),
          finishedAt: new Date(),
          itemsNew: stats.itemsNew,
          itemsUpdated: stats.itemsUpdated,
          itemsDuplicate: stats.itemsDuplicate,
          itemsExpired: stats.itemsExpired,
          itemsFailed: stats.itemsFailed,
          itemsNeedsReview: stats.itemsNeedsReview,
        },
      })
      .catch(() => {});
  }

  return summary;
}
