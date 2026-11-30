import TurndownService from "turndown";
import { parseHTML } from "linkedom";
import { Readability } from "@mozilla/readability";
import { validateExternalUrl } from "@/lib/validate-external-url";

/**
 * The single HTML→markdown fetch path shared by the ad-hoc "Crawl a URL
 * now" button (src/lib/adhoc-crawl.ts) and the scheduled OpportunitySource
 * crawl (src/lib/scheduled-crawl.ts). Extracted from adhoc-crawl.ts when
 * the scheduled runner was (re)built, so both paths keep getting the two
 * production fixes documented there and can't drift apart:
 *
 * 1. Mozilla Readability runs before turndown, so a <nav>-less WordPress
 *    mega-menu can't fill the AI's 12,000-char extraction window with
 *    boilerplate and starve the real article.
 * 2. linkedom (not jsdom) as the DOM — jsdom throws ERR_REQUIRE_ESM under
 *    Turbopack in production and marking it serverExternal doesn't help.
 *
 * Plain Node fetch, not Crawl4AI/Playwright — everything here runs inside
 * a Vercel Function, which can't shell out to Python. JS-rendered-only
 * pages won't extract cleanly; opportunity-listing pages are overwhelmingly
 * server-rendered, so this is the accepted trade-off (documented in
 * adhoc-crawl.ts's header comment).
 *
 * validateExternalUrl runs INSIDE this function — the SSRF guard has to be
 * unskippable for callers, since scheduled-crawl feeds it URLs that came
 * out of third-party RSS feeds, not just admin-typed ones.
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

export type FetchMarkdownResult = { ok: true; markdown: string } | { ok: false; error: string };

export async function fetchPageMarkdown(url: string): Promise<FetchMarkdownResult> {
  const check = await validateExternalUrl(url);
  if (!check.ok) return { ok: false, error: check.reason };

  let html: string;
  try {
    const res = await fetch(url, {
      redirect: "follow",
      headers: {
        // A plain fetch UA gets blocked by some sites' bot filters — a
        // realistic browser UA is a common, low-risk way around that for a
        // single fetch of a page the operator asked for (not a bulk scrape).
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

  return { ok: true, markdown };
}
