import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    opportunitySource: { findMany: vi.fn(), update: vi.fn() },
    rawCrawlResult: { create: vi.fn(), findFirst: vi.fn() },
    crawlRun: { create: vi.fn() },
  },
}));

vi.mock("@/lib/ai", () => ({
  isAiConfigured: vi.fn(() => true),
}));

vi.mock("@/lib/crawl-fetch", () => ({
  fetchPageMarkdown: vi.fn(),
}));

vi.mock("@/lib/crawl-queue", () => ({
  processOneRawCrawlResult: vi.fn(async () => {}),
}));

vi.mock("@/lib/validate-external-url", () => ({
  validateExternalUrl: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/lib/error-log", () => ({
  logError: vi.fn(),
}));

import { prisma } from "@/lib/prisma";
import { isAiConfigured } from "@/lib/ai";
import { fetchPageMarkdown } from "@/lib/crawl-fetch";
import { processOneRawCrawlResult } from "@/lib/crawl-queue";
import { runDueSourceCrawl } from "@/lib/scheduled-crawl";

const mockedFindMany = prisma.opportunitySource.findMany as unknown as ReturnType<typeof vi.fn>;
const mockedSourceUpdate = prisma.opportunitySource.update as unknown as ReturnType<typeof vi.fn>;
const mockedRawCreate = prisma.rawCrawlResult.create as unknown as ReturnType<typeof vi.fn>;
const mockedRawFindFirst = prisma.rawCrawlResult.findFirst as unknown as ReturnType<typeof vi.fn>;
const mockedRunCreate = prisma.crawlRun.create as unknown as ReturnType<typeof vi.fn>;
const mockedIsAiConfigured = isAiConfigured as unknown as ReturnType<typeof vi.fn>;
const mockedFetchPage = fetchPageMarkdown as unknown as ReturnType<typeof vi.fn>;
const mockedProcessOne = processOneRawCrawlResult as unknown as ReturnType<typeof vi.fn>;

type SourceRow = {
  id: string;
  name: string;
  url: string;
  method: string;
  extractionHints: string | null;
  isActive: boolean;
  crawlFrequencyHours: number;
  lastCrawledAt: Date | null;
  autoPublish: boolean;
};

function sourceRow(overrides: Partial<SourceRow> = {}): SourceRow {
  return {
    id: "src-1",
    name: "Example Source",
    url: "https://example.com/listings",
    method: "HTML",
    extractionHints: null,
    isActive: true,
    crawlFrequencyHours: 24,
    lastCrawledAt: null,
    autoPublish: false,
    ...overrides,
  };
}

const RSS_XML = `<?xml version="1.0"?>
<rss version="2.0"><channel>
<item>
  <title>First Item</title>
  <link>https://example.com/item-1</link>
  <description>One</description>
</item>
<item>
  <title>Second Item</title>
  <link>https://example.com/item-2</link>
  <description>Two</description>
</item>
<item>
  <title>Third Item</title>
  <link>https://example.com/item-3</link>
  <description>Three</description>
</item>
</channel></rss>`;

function mockFeedFetch(xml: string) {
  global.fetch = vi.fn(async () => ({
    ok: true,
    status: 200,
    text: async () => xml,
  })) as unknown as typeof fetch;
}

function rawResult(id: string, sourceUrl: string) {
  return { id, sourceUrl, sourceName: "Example Source", markdown: "# md", contentHash: "hash" };
}

describe("runDueSourceCrawl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedIsAiConfigured.mockReturnValue(true);
    mockedSourceUpdate.mockResolvedValue({});
    mockedRunCreate.mockResolvedValue({});
    mockedRawFindFirst.mockResolvedValue(null);
    mockedRawCreate.mockImplementation(async ({ data }: { data: { sourceUrl: string } }) =>
      rawResult(`raw-${mockedRawCreate.mock.calls.length}`, data.sourceUrl)
    );
    mockedFetchPage.mockResolvedValue({ ok: true, markdown: "# Listing content" });
    // Mimic the real processOneRawCrawlResult's stats bookkeeping — it's
    // mocked here, but the EXTRACT CrawlRun only writes when processed > 0.
    mockedProcessOne.mockImplementation(async (_item: unknown, stats: { processed: number }) => {
      stats.processed++;
    });
  });

  it("returns null (clean no-op) when no AI provider is configured", async () => {
    mockedIsAiConfigured.mockReturnValue(false);
    const result = await runDueSourceCrawl();
    expect(result).toBeNull();
    expect(mockedFindMany).not.toHaveBeenCalled();
    expect(mockedProcessOne).not.toHaveBeenCalled();
  });

  it("no-ops cleanly when there are no active sources", async () => {
    mockedFindMany.mockResolvedValue([]);
    const result = await runDueSourceCrawl();
    expect(result).toEqual({
      sourcesDue: 0,
      sourcesAttempted: 0,
      sourcesSucceeded: 0,
      sourcesFailed: 0,
      rssItemsFetched: 0,
      budgetExhausted: false,
      stats: expect.objectContaining({ processed: 0, itemsAutoPublished: 0 }),
    });
    expect(mockedRunCreate).not.toHaveBeenCalled();
    expect(mockedSourceUpdate).not.toHaveBeenCalled();
  });

  it("skips a source that was crawled within its frequency window", async () => {
    mockedFindMany.mockResolvedValue([
      sourceRow({ lastCrawledAt: new Date(Date.now() - 60 * 60 * 1000), crawlFrequencyHours: 24 }), // 1h ago, due in 23h
    ]);
    const result = await runDueSourceCrawl();
    expect(result?.sourcesDue).toBe(0);
    expect(result?.sourcesAttempted).toBe(0);
    expect(mockedFetchPage).not.toHaveBeenCalled();
    expect(mockedSourceUpdate).not.toHaveBeenCalled();
  });

  it("crawls a due HTML source: stores a RawCrawlResult, runs extraction with the source's flags, bumps lastCrawledAt, logs FETCH+EXTRACT runs", async () => {
    mockedFindMany.mockResolvedValue([sourceRow({ autoPublish: true, extractionHints: "look under 'eligibility'" })]);

    const result = await runDueSourceCrawl();

    expect(result?.sourcesDue).toBe(1);
    expect(result?.sourcesAttempted).toBe(1);
    expect(result?.sourcesSucceeded).toBe(1);
    expect(mockedFetchPage).toHaveBeenCalledWith("https://example.com/listings");
    expect(mockedRawCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ sourceId: "src-1", sourceUrl: "https://example.com/listings" }) })
    );
    expect(mockedProcessOne).toHaveBeenCalledTimes(1);
    // autoPublish + extraction hints flow from the source row into the queue item
    expect(mockedProcessOne).toHaveBeenCalledWith(
      expect.objectContaining({
        source: { extractionHints: "look under 'eligibility'" },
        autoPublish: true,
      }),
      expect.objectContaining({ itemsAutoPublished: 0 })
    );
    // lastCrawledAt bumped even on success (due-clock for the next run)
    expect(mockedSourceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "src-1" }, data: { lastCrawledAt: expect.any(Date) } })
    );
    expect(mockedRunCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ phase: "FETCH", trigger: "CRON", sourcesSucceeded: 1 }) })
    );
    expect(mockedRunCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ phase: "EXTRACT", trigger: "CRON" }) })
    );
  });

  it("attempts oldest-due sources first and respects maxSources", async () => {
    mockedFindMany.mockResolvedValue([
      sourceRow({ id: "src-old", lastCrawledAt: new Date(Date.now() - 48 * 3600 * 1000) }),
      sourceRow({ id: "src-newer", lastCrawledAt: new Date(Date.now() - 25 * 3600 * 1000) }),
      sourceRow({ id: "src-newest", lastCrawledAt: new Date(Date.now() - 24.5 * 3600 * 1000) }),
    ]);

    const result = await runDueSourceCrawl({ maxSources: 2 });

    expect(result?.sourcesDue).toBe(3);
    expect(result?.sourcesAttempted).toBe(2);
    const attemptedIds = mockedSourceUpdate.mock.calls.map((c) => c[0].where.id);
    expect(attemptedIds).toEqual(["src-old", "src-newer"]);
    expect(attemptedIds).not.toContain("src-newest");
  });

  it("still bumps lastCrawledAt and counts a failure when the fetch fails", async () => {
    mockedFindMany.mockResolvedValue([sourceRow()]);
    mockedFetchPage.mockResolvedValue({ ok: false, error: "Fetch failed: HTTP 404" });

    const result = await runDueSourceCrawl();

    expect(result?.sourcesFailed).toBe(1);
    expect(result?.sourcesSucceeded).toBe(0);
    // due-clock moves even on failure so a dead source can't eat a budget slot every run
    expect(mockedSourceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "src-1" }, data: { lastCrawledAt: expect.any(Date) } })
    );
    expect(mockedProcessOne).not.toHaveBeenCalled();
    expect(mockedRunCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ phase: "FETCH", sourcesFailed: 1, sourcesSucceeded: 0 }) })
    );
  });

  it("exhausts the budget before attempting anything when the budget is already spent", async () => {
    mockedFindMany.mockResolvedValue([sourceRow()]);
    const result = await runDueSourceCrawl({ budgetMs: 0 });
    expect(result?.budgetExhausted).toBe(true);
    expect(result?.sourcesAttempted).toBe(0);
    expect(mockedFetchPage).not.toHaveBeenCalled();
    expect(mockedRunCreate).not.toHaveBeenCalled();
  });

  describe("RSS sources", () => {
    it("fetches only NEW feed items (skipping ones crawled within the frequency window), capped at 2 per run", async () => {
      mockedFindMany.mockResolvedValue([sourceRow({ method: "RSS", url: "https://example.com/feed" })]);
      mockFeedFetch(RSS_XML);
      // First item's link was already crawled recently → skipped; items 2 and 3 are new
      mockedRawFindFirst
        .mockResolvedValueOnce({ id: "recent-1" }) // item-1: recently crawled
        .mockResolvedValueOnce(null) // item-2: new
        .mockResolvedValueOnce(null); // item-3: new (within cap)

      const result = await runDueSourceCrawl();

      expect(result?.sourcesSucceeded).toBe(1);
      expect(result?.rssItemsFetched).toBe(2);
      // fetchPageMarkdown called for item-2 and item-3 only — never item-1, never item-3 (cap)
      const fetchedLinks = mockedFetchPage.mock.calls.map((c) => c[0]);
      expect(fetchedLinks).toEqual(["https://example.com/item-2", "https://example.com/item-3"]);
      expect(mockedProcessOne).toHaveBeenCalledTimes(2);
      expect(mockedRawFindFirst).toHaveBeenCalledTimes(3);
    });

    it("falls back to fetching the feed URL as plain HTML when the feed parses to zero items", async () => {
      mockedFindMany.mockResolvedValue([sourceRow({ method: "RSS", url: "https://example.com/feed" })]);
      mockFeedFetch("<html><body>Not actually a feed</body></html>");

      const result = await runDueSourceCrawl();

      expect(result?.sourcesSucceeded).toBe(1);
      expect(result?.rssItemsFetched).toBe(1);
      // The single fallback fetch is the feed URL itself, via the HTML pipeline
      expect(mockedFetchPage).toHaveBeenCalledWith("https://example.com/feed");
      expect(mockedProcessOne).toHaveBeenCalledTimes(1);
    });

    it("counts a failed feed fetch as a source failure (no items, no fallback when the feed URL itself is unreachable)", async () => {
      mockedFindMany.mockResolvedValue([sourceRow({ method: "RSS", url: "https://example.com/feed" })]);
      global.fetch = vi.fn(async () => {
        throw new Error("network down");
      }) as unknown as typeof fetch;

      const result = await runDueSourceCrawl();

      expect(result?.sourcesFailed).toBe(1);
      expect(result?.rssItemsFetched).toBe(0);
      // lastCrawledAt still bumped (dead feed retries at the source's own frequency)
      expect(mockedSourceUpdate).toHaveBeenCalled();
    });
  });
});
