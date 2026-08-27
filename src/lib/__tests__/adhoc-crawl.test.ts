import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    rawCrawlResult: { create: vi.fn() },
    crawlRun: { create: vi.fn() },
  },
}));

vi.mock("@/lib/ai", () => ({
  isAiConfigured: vi.fn(() => true),
}));

vi.mock("@/lib/crawl-queue", () => ({
  processOneRawCrawlResult: vi.fn(async () => {}),
}));

import { prisma } from "@/lib/prisma";
import { isAiConfigured } from "@/lib/ai";
import { processOneRawCrawlResult } from "@/lib/crawl-queue";
import { crawlAndExtractUrl } from "@/lib/adhoc-crawl";

const mockedCreate = prisma.rawCrawlResult.create as unknown as ReturnType<typeof vi.fn>;
const mockedRunCreate = prisma.crawlRun.create as unknown as ReturnType<typeof vi.fn>;
const mockedIsAiConfigured = isAiConfigured as unknown as ReturnType<typeof vi.fn>;
const mockedProcessOne = processOneRawCrawlResult as unknown as ReturnType<typeof vi.fn>;

function mockFetchOnce(init: { ok?: boolean; status?: number; contentType?: string; body?: string; throws?: Error }) {
  global.fetch = vi.fn(async () => {
    if (init.throws) throw init.throws;
    return {
      ok: init.ok ?? true,
      status: init.status ?? 200,
      headers: { get: () => init.contentType ?? "text/html" },
      text: async () => init.body ?? "<html><body><h1>Hello</h1><p>Some content</p></body></html>",
    } as unknown as Response;
  }) as unknown as typeof fetch;
}

describe("crawlAndExtractUrl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedIsAiConfigured.mockReturnValue(true);
  });

  it("rejects an invalid URL before ever fetching", async () => {
    const result = await crawlAndExtractUrl("not-a-url");
    expect(result).toEqual({ ok: false, error: expect.any(String) });
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("rejects a private/internal URL (SSRF guard)", async () => {
    const result = await crawlAndExtractUrl("http://127.0.0.1:3000/admin");
    expect(result.ok).toBe(false);
  });

  it("returns an error when no AI provider is configured", async () => {
    mockedIsAiConfigured.mockReturnValue(false);
    const result = await crawlAndExtractUrl("https://example.com/listing");
    expect(result).toEqual({ ok: false, error: "No AI provider configured." });
  });

  it("returns an error when the fetch itself fails", async () => {
    mockFetchOnce({ throws: new Error("network down") });
    const result = await crawlAndExtractUrl("https://example.com/listing");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("network down");
  });

  it("returns an error on a non-2xx response", async () => {
    mockFetchOnce({ ok: false, status: 404 });
    const result = await crawlAndExtractUrl("https://example.com/listing");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("404");
  });

  it("returns an error when the response isn't HTML", async () => {
    mockFetchOnce({ contentType: "application/json" });
    const result = await crawlAndExtractUrl("https://example.com/listing.json");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("HTML");
  });

  it("on success: converts HTML to markdown, stores a RawCrawlResult, runs extraction, and logs a CrawlRun", async () => {
    mockFetchOnce({ body: "<html><body><h1>Scholarship</h1><p>Apply <a href='https://x.com/apply'>here</a>.</p></body></html>" });
    mockedCreate.mockResolvedValue({ id: "raw-1", sourceUrl: "https://example.com/listing", sourceName: "Ad-hoc: example.com", markdown: "# Scholarship\n\nApply [here](https://x.com/apply).", contentHash: "hash" });
    mockedRunCreate.mockResolvedValue({});

    const result = await crawlAndExtractUrl("https://example.com/listing");

    expect(result.ok).toBe(true);
    expect(mockedCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          sourceUrl: "https://example.com/listing",
          sourceName: "Ad-hoc: example.com",
          sourceId: null,
          markdown: expect.stringContaining("Scholarship"),
        }),
      })
    );
    expect(mockedProcessOne).toHaveBeenCalledTimes(1);
    expect(mockedRunCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ phase: "EXTRACT", trigger: "MANUAL" }) }));
    if (result.ok) expect(result.rawCrawlResultId).toBe("raw-1");
  });

  it("strips a large boilerplate mega-menu that isn't wrapped in <nav> so real article content survives the AI's 12000-char window (real bug: scholarshipregion.com)", async () => {
    // A <nav>-free WordPress-style mega-menu, deliberately padded well past
    // 12,000 characters, followed by the actual article — reproduces the
    // real page that triggered this fix (see adhoc-crawl.ts's own comment).
    const menuItem = "<li><a href='https://example.com/category/x'>Scholarships in Some Long Category Name</a></li>";
    const megaMenu = `<div id="mega-menu">${menuItem.repeat(400)}</div>`; // ~40k+ chars, no <nav>/<footer> wrapper
    const article = `
      <article>
        <h1>United Nations Youth Townhall in Germany 2026</h1>
        <p>Applications are now open for the 2026 United Nations Youth Townhall, a fully funded program bringing
        young people together in Heidelberg, Germany to build intergenerational trust and collaboration.</p>
        <h2>Eligibility</h2>
        <p>Applicants must be between 18 and 35 years old and comfortable engaging in English.</p>
        <h2>How to apply</h2>
        <p>Apply via the official <a href="https://example.com/apply">application form</a> before the deadline.</p>
      </article>`;
    mockFetchOnce({ body: `<html><body>${megaMenu}${article}</body></html>` });
    mockedCreate.mockResolvedValue({ id: "raw-2", sourceUrl: "https://example.com/listing", sourceName: "Ad-hoc: example.com", markdown: "irrelevant", contentHash: "hash" });
    mockedRunCreate.mockResolvedValue({});

    const result = await crawlAndExtractUrl("https://example.com/listing");

    expect(result.ok).toBe(true);
    const storedMarkdown = mockedCreate.mock.calls[0][0].data.markdown as string;
    // The real regression: the menu alone used to occupy the entire
    // first-12000-char window the AI sees, so the article never got in.
    expect(storedMarkdown.slice(0, 12_000)).toContain("United Nations Youth Townhall");
    expect(storedMarkdown.slice(0, 12_000)).toContain("Eligibility");
  });

  it("rejects a page with no extractable text content", async () => {
    mockFetchOnce({ body: "<html><head></head><body></body></html>" });
    const result = await crawlAndExtractUrl("https://example.com/blank");
    expect(result.ok).toBe(false);
    expect(mockedCreate).not.toHaveBeenCalled();
  });
});
