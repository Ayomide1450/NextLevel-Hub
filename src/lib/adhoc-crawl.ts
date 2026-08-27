import TurndownService from "turndown";
import { parseHTML } from "linkedom";
import { Readability } from "@mozilla/readability";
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
 *
 * Real-world bugs found and fixed, both live in production, both within the
 * same afternoon:
 * 1. A first version just tag-stripped the whole document before turndown.
 *    On WordPress-style sites (e.g. scholarshipregion.com) the mega-menu/
 *    category sidebar isn't wrapped in a <nav> tag at all, so it survived
 *    stripping and filled the entire first 12,000 characters that
 *    processOneRawCrawlResult sends to the AI (a real Vercel-timeout-driven
 *    cap, see crawl-queue.ts) — the actual article never got seen, so the AI
 *    correctly reported "no opportunity here" on real opportunity pages.
 *    Crawl4AI (the nightly Python path) never hit this because it does real
 *    main-content extraction; naive tag-stripping here did not. Fixed by
 *    running Mozilla's Readability (the same boilerplate-removal library
 *    Firefox's reader view uses) on the fetched HTML first, turndown-ing
 *    only its extracted article body.
 * 2. Readability needs a DOM to parse. The obvious choice, `jsdom`, threw
 *    `ERR_REQUIRE_ESM` in production (`node_modules/@exodus/bytes/
 *    encoding-lite.js`, a transitive dep of jsdom's `html-encoding-sniffer`)
 *    — Turbopack's server bundler externalizes the package per
 *    serverExternalPackages, but its own require-shim for loading that
 *    external still can't handle jsdom's internal synchronous require() of
 *    a pure-ESM file (confirmed: adding jsdom to next.config.js's
 *    serverExternalPackages did NOT fix it — same "marking it external
 *    doesn't help" story as this file's sharp comment). Swapped to
 *    `linkedom` instead — a lightweight, serverless-friendly DOM
 *    implementation with no heavy/ESM-only transitive deps, widely used
 *    with Readability specifically for this reason.
 */
const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });
turndown.remove(["script", "style", "nav", "footer", "noscript", "iframe"]);

const MAX_MARKDOWN_CHARS = 40_000; // generous ceiling before extraction's own 12000-char slice — just bounds what we store/hash

function extractArticleHtml(html: string, url: string): string {
  try {
    const { document } = parseHTML(html, { location: { href: url } });
    const article = new Readability(document as unknown as Document).parse();
    if (article?.content && article.content.trim().length > 200) return article.content;
  } catch {
    // Readability can throw on malformed/unusual markup — fall through to the whole document.
  }
  return html;
}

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
    const articleHtml = extractArticleHtml(html, url);
    markdown = turndown.turndown(articleHtml).trim().slice(0, MAX_MARKDOWN_CHARS);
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
