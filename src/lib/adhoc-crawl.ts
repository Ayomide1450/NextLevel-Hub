import { prisma } from "@/lib/prisma";
import { validateExternalUrl } from "@/lib/validate-external-url";
import { hashContent } from "@/lib/content-hash";
import { isAiConfigured } from "@/lib/ai";
import { fetchPageMarkdown } from "@/lib/crawl-fetch";
import { processOneRawCrawlResult, type CrawlQueueBatchResult } from "@/lib/crawl-queue";

/**
 * Ad-hoc single-URL crawl: an admin pastes any URL on
 * /admin/crawler-monitoring and it's fetched, converted to markdown, and run
 * through the exact same AI-extraction/dedup/change-detection pipeline as
 * the scheduled OpportunitySource crawl (src/lib/scheduled-crawl.ts) — just
 * without waiting for a source to be registered or the next scheduled run.
 * Deliberately its own module rather than a new OpportunitySource.method
 * value: it's a one-off, not a recurring, tracked source (sourceId stays
 * null on the RawCrawlResult row, same as any legacy pre-OpportunitySource
 * row — see that model's own comment).
 *
 * The fetch/Readability/turndown machinery (and its two production-bug
 * fixes — mega-menu boilerplate flooding the AI's window, jsdom ESM
 * failure under Turbopack) now lives in src/lib/crawl-fetch.ts, shared
 * with the scheduled crawl; the full story stays documented there and in
 * the original comments preserved in git history. This module owns only
 * the ad-hoc orchestration: validate → require AI → fetch → store →
 * extract → log a MANUAL CrawlRun.
 *
 * Auto-publish deliberately does NOT apply here (no `autoPublish` flag is
 * passed to processOneRawCrawlResult): an admin is sitting at the button,
 * and reviewing the AI_DRAFT this produces IS their next click.
 */
export type AdhocCrawlResult =
  | { ok: true; rawCrawlResultId: string; stats: CrawlQueueBatchResult }
  | { ok: false; error: string };

export async function crawlAndExtractUrl(url: string): Promise<AdhocCrawlResult> {
  const check = await validateExternalUrl(url);
  if (!check.ok) return { ok: false, error: check.reason };

  if (!isAiConfigured()) return { ok: false, error: "No AI provider configured." };

  const fetched = await fetchPageMarkdown(url);
  if (!fetched.ok) return { ok: false, error: fetched.error };
  const markdown = fetched.markdown;

  const parsedUrl = new URL(url);
  const contentHash = hashContent(markdown);

  const rawResult = await prisma.rawCrawlResult.create({
    data: {
      sourceName: parsedUrl.hostname,
      sourceUrl: url,
      markdown,
      contentHash,
      sourceId: null, // one-off, not tied to a recurring OpportunitySource
    },
  });

  const stats: CrawlQueueBatchResult = { processed: 0, itemsNew: 0, itemsUpdated: 0, itemsDuplicate: 0, itemsExpired: 0, itemsFailed: 0, itemsNeedsReview: 0, itemsAutoPublished: 0 };
  await processOneRawCrawlResult(
    { id: rawResult.id, sourceUrl: rawResult.sourceUrl, sourceName: rawResult.sourceName, markdown: rawResult.markdown, contentHash: rawResult.contentHash, source: null },
    stats
  );

  await prisma.crawlRun.create({
    data: {
      phase: "EXTRACT",
      trigger: "MANUAL",
      startedAt: new Date(),
      finishedAt: new Date(),
      itemsNew: stats.itemsNew,
      itemsUpdated: stats.itemsUpdated,
      itemsDuplicate: stats.itemsDuplicate,
      itemsExpired: stats.itemsExpired,
      itemsFailed: stats.itemsFailed,
      itemsNeedsReview: stats.itemsNeedsReview,
    },
  });

  return { ok: true, rawCrawlResultId: rawResult.id, stats };
}
