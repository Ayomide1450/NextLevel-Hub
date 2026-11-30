/**
 * Minimal dependency-free RSS 2.0 / Atom feed parser for the scheduled
 * crawl's method:"RSS" sources (src/lib/scheduled-crawl.ts).
 *
 * Deliberately regex-based rather than pulling in an XML library: this
 * app has no XML dependency today and feeds are machine-generated,
 * well-formed documents — a constrained <item>/<entry> extractor covers
 * reality without a new production dependency. It is NOT a general XML
 * parser, and callers must treat empty output as "feed didn't parse"
 * (scheduled-crawl falls back to fetching the feed URL as a plain HTML
 * page in that case).
 *
 * What it needs from each entry: a title, an absolute link (the page the
 * scheduled crawl will fetch and run through the normal HTML pipeline),
 * and a description preview (carried along for context/debugging — the
 * real extraction still happens from the fetched page, never from the
 * feed snippet).
 */
export type FeedItem = {
  title: string;
  link: string;
  description: string;
};

function decodeEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&amp;/gi, "&")
    // After &amp; so double-encoded "&amp;nbsp;" resolves too.
    .replace(/&nbsp;/gi, " ");
}

function stripTags(html: string): string {
  // Decode FIRST, then strip: feeds routinely entity-encode their markup
  // (&lt;p&gt;…&lt;/p&gt; inside <description>), and stripping before
  // decoding let those tags survive as literal text in the output.
  return decodeEntities(html)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function firstTag(block: string, tag: string): string | null {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  return m ? m[1].trim() : null;
}

function firstLink(block: string): string | null {
  // RSS: <link>https://…</link>
  const nested = firstTag(block, "link");
  if (nested && /^https?:\/\//i.test(nested)) return decodeEntities(nested).trim();
  // Atom: <link href="https://…" …/> (often self-closing, so the regex
  // above either misses it or captures a sibling's text)
  const href = block.match(/<link[^>]*\shref=["']([^"']+)["'][^>]*\/?>/i);
  if (href) return decodeEntities(href[1]).trim();
  if (nested) {
    const text = decodeEntities(nested).replace(/<[^>]*>/g, "").trim();
    if (/^https?:\/\//i.test(text)) return text;
  }
  return null;
}

/**
 * Parses a raw RSS 2.0 or Atom document into feed items. Entries without a
 * resolvable absolute http(s) link are skipped — the scheduled crawl can
 * only fetch absolute URLs, and relative links in feeds are resolved by
 * the feed reader, not by us (guessing a base URL would risk crawling the
 * wrong page entirely).
 */
export function parseFeed(xml: string): FeedItem[] {
  const blocks = xml.match(/<(?:item|entry)(?:\s[^>]*)?>[\s\S]*?<\/(?:item|entry)>/gi) ?? [];
  const items: FeedItem[] = [];

  for (const block of blocks) {
    const titleRaw = firstTag(block, "title");
    const link = firstLink(block);
    if (!link) continue;

    const descRaw =
      firstTag(block, "description") ??
      firstTag(block, "summary") ??
      // content:encoded — namespaced tag, so firstTag's exact-name match
      // can't reach it.
      (block.match(/<content:encoded(?:\s[^>]*)?>([\s\S]*?)<\/content:encoded>/i)?.[1].trim() ?? null);
    const title = titleRaw ? stripTags(titleRaw) : "";
    if (!title) continue;

    items.push({
      title,
      link,
      description: descRaw ? stripTags(descRaw).slice(0, 500) : "",
    });
  }

  return items;
}
