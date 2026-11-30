import { describe, it, expect } from "vitest";
import { parseFeed } from "@/lib/rss";

const RSS_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Example Scholarships</title>
    <item>
      <title>Fully Funded PhD in Germany 2027</title>
      <link>https://example.com/scholarships/phd-germany-2027</link>
      <description>&lt;p&gt;A &lt;strong&gt;fully funded&lt;/strong&gt; doctoral position.&amp;nbsp;Apply now.&lt;/p&gt;</description>
    </item>
    <item>
      <title><![CDATA[Women in STEM Fellowship & Grand Challenge]]></title>
      <link>https://example.com/scholarships/women-stem</link>
      <description><![CDATA[<p>For women pursuing careers in science.</p>]]></description>
    </item>
    <item>
      <title>Relative-link entry</title>
      <link>/scholarships/relative</link>
      <description>Should be skipped — no absolute URL.</description>
    </item>
    <item>
      <title></title>
      <link>https://example.com/scholarships/no-title</link>
      <description>No title — should be skipped.</description>
    </item>
  </channel>
</rss>`;

const ATOM_FEED = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Example Atom Feed</title>
  <entry>
    <title>Grant for Climate Research</title>
    <link href="https://example.com/grants/climate-research" rel="alternate"/>
    <summary>Funding for early-career climate researchers.</summary>
  </entry>
  <entry>
    <title>Entry with no resolvable link</title>
    <link rel="self"/>
    <summary>No href — skipped.</summary>
  </entry>
</feed>`;

describe("parseFeed", () => {
  it("parses RSS 2.0 items into title/link/description", () => {
    const items = parseFeed(RSS_FEED);
    // 4 items in the feed: 2 valid, 1 relative link, 1 empty title
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      title: "Fully Funded PhD in Germany 2027",
      link: "https://example.com/scholarships/phd-germany-2027",
      description: "A fully funded doctoral position. Apply now.",
    });
    expect(items[1].title).toBe("Women in STEM Fellowship & Grand Challenge");
    expect(items[1].link).toBe("https://example.com/scholarships/women-stem");
  });

  it("decodes CDATA, HTML tags, and entities in titles/descriptions", () => {
    const items = parseFeed(RSS_FEED);
    // CDATA unwrapped, bare "&" preserved (not double-escaped)
    expect(items[1].title).toBe("Women in STEM Fellowship & Grand Challenge");
    // Entity-encoded markup (&lt;p&gt;…) must not survive as literal tags
    expect(items[0].description).not.toContain("<p>");
    expect(items[0].description).not.toContain("<strong>");
    expect(items[0].description).not.toContain("&amp;");
    expect(items[0].description).not.toContain("&nbsp;");
    expect(items[0].description).toBe("A fully funded doctoral position. Apply now.");
  });

  it("skips entries without an absolute http(s) link or a title", () => {
    const items = parseFeed(RSS_FEED);
    expect(items.some((i) => i.link.includes("relative"))).toBe(false);
    expect(items.some((i) => i.link.includes("no-title"))).toBe(false);
  });

  it("parses Atom entries via href-style links and summary", () => {
    const items = parseFeed(ATOM_FEED);
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual({
      title: "Grant for Climate Research",
      link: "https://example.com/grants/climate-research",
      description: "Funding for early-career climate researchers.",
    });
  });

  it("falls back to content:encoded when description/summary is absent", () => {
    const feed = `<?xml version="1.0"?>
<rss version="2.0"><channel>
<item>
  <title>Content Encoded Item</title>
  <link>https://example.com/x</link>
  <content:encoded><![CDATA[<p>Long-form body from the feed.</p>]]></content:encoded>
</item>
</channel></rss>`;
    const items = parseFeed(feed);
    expect(items).toHaveLength(1);
    expect(items[0].description).toContain("Long-form body from the feed.");
  });

  it("caps descriptions at 500 characters", () => {
    const feed = `<?xml version="1.0"?>
<rss version="2.0"><channel>
<item>
  <title>Long Description Item</title>
  <link>https://example.com/long</link>
  <description>${"word ".repeat(300)}</description>
</item>
</channel></rss>`;
    const items = parseFeed(feed);
    expect(items[0].description.length).toBeLessThanOrEqual(500);
  });

  it("returns an empty array for garbage or empty input", () => {
    expect(parseFeed("")).toEqual([]);
    expect(parseFeed("<html><body>not a feed</body></html>")).toEqual([]);
    expect(parseFeed("<?xml version='1.0'?><rss><channel></channel></rss>")).toEqual([]);
  });
});
