import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const { mockGetCached, mockPutCached } = vi.hoisted(() => ({
  mockGetCached: vi.fn(),
  mockPutCached: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  getCachedTtsAudio: mockGetCached,
  putCachedTtsAudio: mockPutCached,
}));

import { generateSpeech, ttsCacheKey, __resetGroqCooldown } from "@/lib/text-to-speech";

function wav(bytes: number[]): Buffer {
  const data = Buffer.from(bytes);
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0);
  fmt.writeUInt16LE(1, 2);
  fmt.writeUInt32LE(24000, 4);
  fmt.writeUInt32LE(48000, 8);
  fmt.writeUInt16LE(2, 12);
  fmt.writeUInt16LE(16, 14);
  const riff = Buffer.alloc(12);
  riff.write("RIFF", 0, "ascii");
  riff.writeUInt32LE(4 + 24 + 8 + data.length, 4);
  riff.write("WAVE", 8, "ascii");
  const fmtH = Buffer.alloc(8);
  fmtH.write("fmt ", 0, "ascii");
  fmtH.writeUInt32LE(16, 4);
  const dataH = Buffer.alloc(8);
  dataH.write("data", 0, "ascii");
  dataH.writeUInt32LE(data.length, 4);
  return Buffer.concat([riff, fmtH, fmt, dataH, data]);
}

// Both TTS providers sit on free tiers with hard daily ceilings, and the
// usage pattern wasted nearly all of it: HR questions repeat heavily across
// candidates, so "Tell me about yourself" was re-synthesized for every single
// person. The cache is where the saved quota actually comes from — the
// breakers only avoid wasted round-trips once quota is already gone.
describe("TTS caching", () => {
  const originalGroq = process.env.GROQ_API_KEY;
  const originalGemini = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    __resetGroqCooldown();
    process.env.GROQ_API_KEY = "test-key";
    delete process.env.GEMINI_API_KEY;
    mockGetCached.mockResolvedValue(null);
    mockPutCached.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalGroq;
    if (originalGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGemini;
  });

  it("serves a cache hit without calling any provider", async () => {
    const cached = wav([9, 9, 9]);
    mockGetCached.mockResolvedValue(cached);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateSpeech("Tell me about yourself.", "diana");

    expect(Buffer.compare(result, cached)).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockPutCached).not.toHaveBeenCalled(); // nothing new to store
  });

  it("stores the clip after a miss, under the content-addressed key", async () => {
    const fresh = wav([1, 2, 3]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => fresh.buffer.slice(fresh.byteOffset, fresh.byteOffset + fresh.byteLength),
      }) as unknown as Response)
    );

    await generateSpeech("Tell me about yourself.", "diana");

    expect(mockPutCached).toHaveBeenCalledTimes(1);
    expect(mockPutCached.mock.calls[0][0]).toBe(ttsCacheKey("Tell me about yourself.", "diana"));
  });

  // The cache is a quota optimization, and TTS already degrades to the
  // browser voice. A broken cache must never be the reason an interview
  // loses its voice.
  it("synthesizes normally when the cache read fails", async () => {
    mockGetCached.mockRejectedValue(new Error("storage down"));
    const fresh = wav([4, 5]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => fresh.buffer.slice(fresh.byteOffset, fresh.byteOffset + fresh.byteLength),
      }) as unknown as Response)
    );

    const result = await generateSpeech("Why this role?", "diana");

    expect(Buffer.compare(result, fresh)).toBe(0);
  });

  it("ignores an empty cached object rather than playing silence", async () => {
    mockGetCached.mockResolvedValue(Buffer.alloc(0));
    const fresh = wav([7]);
    const fetchMock = vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => fresh.buffer.slice(fresh.byteOffset, fresh.byteOffset + fresh.byteLength),
    }) as unknown as Response);
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateSpeech("Why this role?", "diana");

    expect(fetchMock).toHaveBeenCalled();
    expect(Buffer.compare(result, fresh)).toBe(0);
  });
});
