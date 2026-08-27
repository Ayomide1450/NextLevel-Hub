import TurndownService from "turndown";
import { prisma } from "@/lib/prisma";
import { validateExternalUrl } from "@/lib/validate-external-url";
import { hashContent } from "@/lib/content-hash";
import { isAiConfigured } from "@/lib/ai";
import { processOneRawCrawlResult, type CrawlQueueBatchResult } from "@/lib/crawl-queue";

/**
 * Ad-hoc single-URL crawl: an admin pastes any URL on
 * /admin/crawler-monitoring and it's fetched, converted to markdown, and run
 * through the exact same AI-extraction/dedup/change-detection pipeline as
 * the nightly OpportunitySource crawl (src/lib/crawl-queue.ts) — just
 * without waiting for a source to be registered or the next scheduled run.
 * Deliberately its own module rather than a new OpportunitySource.method
 * value: it's a one-off, not a recurring, tracked source (sourceId stays
 * null on the RawCrawlResult row, same as any legacy pre-OpportunitySource
 * row — see that model's own comment).
 *
 * Fetches with a plain Node `fetch`, not Crawl4AI/Playwright — this runs
 * inside the Next.js server (Vercel Function), which can't shell out to the
 * Python crawler. That means JS-rendered-only pages won't extract cleanly
 * (same limitation any server-side fetch has), but the vast majority of
 * opportunity-listing pages are plain server-rendered HTML.
 */
const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });
turndown.remove(["script", "style", "nav", "footer", "noscript", "iframe"]);

const MAX_MARKDOWN_CHARS = 40_000; // generous ceiling before extraction's own 12000-char slice — just bounds what we store/hash

export type AdhocCrawlResult =
  | { ok: true; rawCrawlResultId: string; stats: CrawlQueueBatchResult }
  | { ok: false; error: string };

export async function crawlAndExtractUrl(url: string): Promise<AdhocCrawlResult> {
  const check = await validateExternalUrl(url);
  if (!check.ok) return { ok: false, error: check.reason };

  if (!isAiConfigured()) return { ok: false, error: "No AI provider configured." };

  let html: string;
  try {
    const res = await fetch(url, {
      redirect: "follow",
      headers: {
        // A plain fetch UA gets blocked by some sites' bot filters — a
        // realistic browser UA is a common, low-risk way around that for a
        // single admin-initiated fetch (not a bulk scrape).
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return { ok: false, error: `Fetch failed: HTTP ${res.status}.` };
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("html")) return { ok: false, error: `That URL didn't return HTML (content-type: ${contentType || "unknown"}).` };
    html = await res.text();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? `Couldn't fetch that URL: ${err.message}` : "Couldn't fetch that URL." };
  }

  let markdown: string;
  try {
    markdown = turndown.turndown(html).trim().slice(0, MAX_MARKDOWN_CHARS);
  } catch {
    return { ok: false, error: "Couldn't parse that page's HTML." };
  }
  if (!markdown) return { ok: false, error: "That page had no extractable text content." };

  const parsedUrl = new URL(url);
  const contentHash = hashContent(markdown);

  const rawResult = await prisma.rawCrawlResult.create({
    data: {
      sourceName: `Ad-hoc: ${parsedUrl.hostname}`,
      sourceUrl: url,
      markdown,
      contentHash,
      sourceId: null, // one-off, not tied to a recurring OpportunitySource
    },
  });

  const stats: CrawlQueueBatchResult = { processed: 0, itemsNew: 0, itemsUpdated: 0, itemsDuplicate: 0, itemsExpired: 0, itemsFailed: 0, itemsNeedsReview: 0 };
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
