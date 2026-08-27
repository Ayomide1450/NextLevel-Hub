import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateEmbedding, isEmbeddingConfigured, buildOpportunityEmbeddingText } from "@/lib/embeddings";

const ORIGINAL_KEY = process.env.GEMINI_API_KEY;

function mockFetchOnce(init: { ok?: boolean; status?: number; body?: unknown; text?: string; throws?: Error }) {
  global.fetch = vi.fn(async () => {
    if (init.throws) throw init.throws;
    return {
      ok: init.ok ?? true,
      status: init.status ?? 200,
      text: async () => init.text ?? "",
      json: async () => init.body ?? {},
    } as unknown as Response;
  }) as unknown as typeof fetch;
}

describe("generateEmbedding", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-key";
  });
  afterEach(() => {
    process.env.GEMINI_API_KEY = ORIGINAL_KEY;
    vi.restoreAllMocks();
  });

  it("returns a real error string, not a generic message, when GEMINI_API_KEY is unset", async () => {
    delete process.env.GEMINI_API_KEY;
    const result = await generateEmbedding("some text");
    expect(result.embedding).toBeNull();
    expect(result.error).toMatch(/GEMINI_API_KEY/);
  });

  it("returns an error for empty text without calling fetch", async () => {
    global.fetch = vi.fn();
    const result = await generateEmbedding("   ");
    expect(result.embedding).toBeNull();
    expect(result.error).toBeTruthy();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // The real production bug this locks in: a plain network/API timeout was
  // getting reported to the admin as "returned null ... despite
  // GEMINI_API_KEY being set" with zero detail, which got mis-triaged as a
  // key/permissions problem. The real error must now surface.
  it("surfaces the real error message on a timeout that persists through the retry, not a generic one", async () => {
    global.fetch = vi.fn(async () => {
      throw new (class TimeoutError extends Error { name = "TimeoutError"; })("The operation was aborted due to timeout");
    }) as unknown as typeof fetch;
    const result = await generateEmbedding("some text");
    expect(result.embedding).toBeNull();
    expect(result.error).toContain("TimeoutError");
    expect(result.error).toContain("aborted due to timeout");
    expect(global.fetch).toHaveBeenCalledTimes(2); // original attempt + one retry
  });

  // A timeout is transient by nature — this is the real-world case a plain
  // Gemini network blip should recover from without ever surfacing an alert.
  it("recovers on the retry after an initial timeout", async () => {
    let calls = 0;
    global.fetch = vi.fn(async () => {
      calls++;
      if (calls === 1) throw new (class TimeoutError extends Error { name = "TimeoutError"; })("timeout");
      return { ok: true, status: 200, text: async () => "", json: async () => ({ embedding: { values: [0.4, 0.5] } }) } as unknown as Response;
    }) as unknown as typeof fetch;
    const result = await generateEmbedding("some text");
    expect(result.embedding).toEqual([0.4, 0.5]);
    expect(calls).toBe(2);
  });

  it("does not retry a non-2xx HTTP response — it would just fail the same way again", async () => {
    mockFetchOnce({ ok: false, status: 500, text: "Internal error" });
    const result = await generateEmbedding("some text");
    expect(result.embedding).toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("surfaces the real HTTP status and body on a non-2xx response", async () => {
    mockFetchOnce({ ok: false, status: 403, text: "PERMISSION_DENIED: API key invalid" });
    const result = await generateEmbedding("some text");
    expect(result.embedding).toBeNull();
    expect(result.error).toContain("403");
    expect(result.error).toContain("PERMISSION_DENIED");
  });

  it("returns an error when the response has no embedding values", async () => {
    mockFetchOnce({ ok: true, body: {} });
    const result = await generateEmbedding("some text");
    expect(result.embedding).toBeNull();
    expect(result.error).toBeTruthy();
  });

  it("returns the embedding values on success", async () => {
    mockFetchOnce({ ok: true, body: { embedding: { values: [0.1, 0.2, 0.3] } } });
    const result = await generateEmbedding("some text");
    expect(result.embedding).toEqual([0.1, 0.2, 0.3]);
    expect(result.error).toBeUndefined();
  });
});

describe("isEmbeddingConfigured", () => {
  afterEach(() => {
    process.env.GEMINI_API_KEY = ORIGINAL_KEY;
  });

  it("reflects whether GEMINI_API_KEY is set", () => {
    process.env.GEMINI_API_KEY = "x";
    expect(isEmbeddingConfigured()).toBe(true);
    delete process.env.GEMINI_API_KEY;
    expect(isEmbeddingConfigured()).toBe(false);
  });
});

describe("buildOpportunityEmbeddingText", () => {
  it("repeats title for search weight and drops missing eligibility", () => {
    const text = buildOpportunityEmbeddingText({ title: "Scholars", organization: "Org", description: "Desc", category: "SCHOLARSHIP", eligibility: null });
    expect(text.match(/Scholars/g)?.length).toBe(2);
    expect(text).not.toContain("null");
  });
});
