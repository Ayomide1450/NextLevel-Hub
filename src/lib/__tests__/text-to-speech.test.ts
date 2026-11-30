import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  generateSpeech,
  isTextToSpeechConfigured,
  splitTextForTts,
  concatWav,
  decodeGeminiAudio,
  parseGroqRetryAfterMs,
  __resetGroqCooldown,
} from "@/lib/text-to-speech";

/** Builds a minimal, valid canonical PCM WAV buffer wrapping the given sample bytes — enough for parseWav/concatWav to round-trip. */
function makeWav(sampleBytes: number[]): Buffer {
  const data = Buffer.from(sampleBytes);
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0); // PCM
  fmt.writeUInt16LE(1, 2); // mono
  fmt.writeUInt32LE(24000, 4); // sample rate
  fmt.writeUInt32LE(48000, 8); // byte rate
  fmt.writeUInt16LE(2, 12); // block align
  fmt.writeUInt16LE(16, 14); // bits per sample

  const riffHeader = Buffer.alloc(12);
  riffHeader.write("RIFF", 0, "ascii");
  riffHeader.writeUInt32LE(4 + (8 + fmt.length) + (8 + data.length), 4);
  riffHeader.write("WAVE", 8, "ascii");

  const fmtHeader = Buffer.alloc(8);
  fmtHeader.write("fmt ", 0, "ascii");
  fmtHeader.writeUInt32LE(fmt.length, 4);

  const dataHeader = Buffer.alloc(8);
  dataHeader.write("data", 0, "ascii");
  dataHeader.writeUInt32LE(data.length, 4);

  return Buffer.concat([riffHeader, fmtHeader, fmt, dataHeader, data]);
}

describe("isTextToSpeechConfigured", () => {
  const originalGroq = process.env.GROQ_API_KEY;
  const originalGemini = process.env.GEMINI_API_KEY;
  afterEach(() => {
    if (originalGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalGroq;
    if (originalGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGemini;
  });

  it("is true when either Groq or Gemini is configured", () => {
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    expect(isTextToSpeechConfigured()).toBe(false);
    process.env.GROQ_API_KEY = "test-key";
    expect(isTextToSpeechConfigured()).toBe(true);
    delete process.env.GROQ_API_KEY;
    process.env.GEMINI_API_KEY = "test-key";
    expect(isTextToSpeechConfigured()).toBe(true);
  });
});

describe("decodeGeminiAudio", () => {
  it("wraps raw PCM in a playable WAV and passes through a WAV response", () => {
    const pcm = Buffer.from([1, 2, 3, 4]);
    const wrapped = decodeGeminiAudio(pcm.toString("base64"));
    expect(wrapped.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wrapped.toString("ascii", 36, 40)).toBe("data");
    expect(Array.from(wrapped.subarray(44))).toEqual([1, 2, 3, 4]);
    expect(Buffer.compare(decodeGeminiAudio(wrapped.toString("base64")), wrapped)).toBe(0);
  });
});

describe("splitTextForTts", () => {
  it("returns the whole text as one chunk when it's already under the cap", () => {
    expect(splitTextForTts("Tell me about yourself.", 200)).toEqual(["Tell me about yourself."]);
  });

  it("splits on sentence boundaries, never mid-sentence, when it fits", () => {
    const text = "Why do you want this role? What is your biggest strength?";
    const chunks = splitTextForTts(text, 30);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(30);
    expect(chunks.join(" ")).toContain("Why do you want this role?");
    expect(chunks.join(" ")).toContain("What is your biggest strength?");
  });

  it("hard-splits a single sentence that alone exceeds the cap, on word boundaries", () => {
    const longSentence = "This is a single very long run-on sentence that just keeps going and going without any punctuation to break on at all";
    const chunks = splitTextForTts(longSentence, 40);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(40);
    // No word should have been dropped or mangled by the split.
    expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(longSentence);
  });

  it("every chunk respects the 200-char default cap (Orpheus's real limit)", () => {
    const question =
      "Tell me about a time you disagreed with a teammate's technical decision, how you handled the disagreement, what the eventual outcome was for the project, and what you'd do differently next time. Also walk me through how you'd apply that lesson today.";
    const chunks = splitTextForTts(question);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(200);
  });
});

describe("concatWav", () => {
  it("returns the single buffer unchanged when there's only one", () => {
    const wav = makeWav([1, 2, 3, 4]);
    expect(concatWav([wav])).toBe(wav);
  });

  it("stitches multiple WAV clips' sample data into one valid WAV", () => {
    const a = makeWav([1, 2, 3, 4]);
    const b = makeWav([5, 6, 7, 8]);
    const combined = concatWav([a, b]);

    expect(combined.toString("ascii", 0, 4)).toBe("RIFF");
    expect(combined.toString("ascii", 8, 12)).toBe("WAVE");
    // The combined data chunk should carry both clips' sample bytes, in order.
    const dataStart = combined.indexOf("data") + 8;
    const combinedData = combined.subarray(dataStart);
    expect(Array.from(combinedData)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe("generateSpeech", () => {
  beforeEach(() => {
    process.env.GROQ_API_KEY = "test-key";
    delete process.env.GEMINI_API_KEY;
    // Module state by design (see the breaker comment in text-to-speech.ts) —
    // without this a 429 in one test would skip Groq in every later one.
    __resetGroqCooldown();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.GEMINI_API_KEY;
  });

  it("returns the raw audio bytes for a short question (single chunk), falling back to the default voice for an unknown id", async () => {
    let sentBody: Record<string, unknown> = {};
    const fakeWav = makeWav([1, 2, 3, 4]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        sentBody = JSON.parse(init.body as string);
        return {
          ok: true,
          arrayBuffer: async () => fakeWav.buffer.slice(fakeWav.byteOffset, fakeWav.byteOffset + fakeWav.byteLength),
        } as unknown as Response;
      })
    );

    const result = await generateSpeech("Tell me about yourself.", "Not-A-Real-Voice");

    expect(Buffer.compare(result, fakeWav)).toBe(0);
    expect(sentBody.voice).toBe("diana"); // invalid voice silently falls back to the default, never sent as-is
    expect(sentBody.input).toBe("Tell me about yourself.");
    expect(sentBody.model).toBe("canopylabs/orpheus-v1-english");
  });

  it("issues one request per >200-char chunk and stitches the results", async () => {
    const longQuestion =
      "Tell me about a time you disagreed with a teammate's technical decision, how you handled the disagreement, what the eventual outcome was for the project, and what you'd do differently next time. Also walk me through how you'd apply that lesson today.";
    const expectedChunks = splitTextForTts(longQuestion);
    expect(expectedChunks.length).toBeGreaterThan(1); // sanity check this fixture actually exercises chunking

    let callCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        callCount += 1;
        const wav = makeWav([callCount]); // one distinct sample byte per call, so ordering is verifiable
        return {
          ok: true,
          arrayBuffer: async () => wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength),
        } as unknown as Response;
      })
    );

    const result = await generateSpeech(longQuestion, "diana");
    expect(callCount).toBe(expectedChunks.length);

    const dataStart = result.indexOf("data") + 8;
    const combinedData = Array.from(result.subarray(dataStart));
    expect(combinedData).toEqual(expectedChunks.map((_, i) => i + 1)); // stitched in call order
  });

  it("throws with the upstream status when Groq returns a non-OK response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 400,
        text: async () => "model not found",
      } as unknown as Response))
    );

    await expect(generateSpeech("Tell me about yourself.", "diana")).rejects.toThrow(/400/);
  });

  it("falls back to Gemini when Groq is rate limited", async () => {
    process.env.GEMINI_API_KEY = "gemini-test-key";
    const fakeWav = makeWav([9, 8, 7]);
    const fetchMock = vi.fn(async (url: string, _init: RequestInit) => {
      if (String(url).includes("api.groq.com")) {
        return {
          ok: false,
          status: 429,
          text: async () => JSON.stringify({ error: { message: "Rate limit reached" } }),
        } as unknown as Response;
      }
      return {
        ok: true,
        json: async () => ({
          steps: [{ content: [{ type: "audio", data: fakeWav.toString("base64") }] }],
        }),
      } as unknown as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateSpeech("Tell me about yourself.", "diana");
    expect(Buffer.compare(result, fakeWav)).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const geminiInit = fetchMock.mock.calls[1][1] as RequestInit;
    expect(JSON.parse(geminiInit.body as string).generation_config.speech_config).toEqual([{ voice: "Kore" }]);
  });
});

// The free Orpheus tier has a tokens-per-DAY ceiling (3600 — roughly 15
// candidates' worth of questions). Once it's gone, every further request
// 429s, so the breaker exists to stop paying a full round-trip per question
// just to learn that again.
describe("parseGroqRetryAfterMs", () => {
  it("backs off hard on a tokens-per-day limit, ignoring the short stated delay", () => {
    const body =
      '{"error":{"message":"Rate limit reached for model `canopylabs/orpheus-v1-english` ... on tokens per day (TPD): Limit 3600, Used 3436, Requested 168. Please try again in 1m36s."}}';
    // Honouring "1m36s" on a daily limit just means 429-ing again a minute
    // later, all day — the quota is gone until the daily reset.
    expect(parseGroqRetryAfterMs(body)).toBe(30 * 60 * 1000);
  });

  it("honours the stated delay for a non-daily limit", () => {
    expect(parseGroqRetryAfterMs("Please try again in 1m36s")).toBe(96_000);
    expect(parseGroqRetryAfterMs("Please try again in 7.66s")).toBe(7_660);
  });

  it("prefers a retry-after header when there's no daily limit", () => {
    expect(parseGroqRetryAfterMs("slow down", "45")).toBe(45_000);
  });

  it("caps any single cooldown at an hour and defaults when it can't tell", () => {
    expect(parseGroqRetryAfterMs("slow down", "99999")).toBe(60 * 60 * 1000);
    expect(parseGroqRetryAfterMs("something unparseable")).toBe(60_000);
  });
});

describe("generateSpeech Groq quota breaker", () => {
  const originalGroq = process.env.GROQ_API_KEY;
  const originalGemini = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    process.env.GROQ_API_KEY = "test-key";
    process.env.GEMINI_API_KEY = "gemini-test-key";
    __resetGroqCooldown();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    __resetGroqCooldown();
    if (originalGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalGroq;
    if (originalGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGemini;
  });

  function stubGroq429ThenGemini() {
    return vi.fn(async (url: string) => {
      if (String(url).includes("api.groq.com")) {
        return {
          ok: false,
          status: 429,
          headers: { get: () => null },
          text: async () => '{"error":{"message":"Rate limit reached ... on tokens per day (TPD): Limit 3600"}}',
        } as unknown as Response;
      }
      return {
        ok: true,
        json: async () => ({
          steps: [{ content: [{ type: "audio", data: makeWav([9, 8, 7]).toString("base64") }] }],
        }),
      } as unknown as Response;
    });
  }

  it("stops calling Groq on subsequent questions once the daily quota 429s", async () => {
    const fetchMock = stubGroq429ThenGemini();
    vi.stubGlobal("fetch", fetchMock);

    await generateSpeech("First question?", "diana");
    const afterFirst = fetchMock.mock.calls.length;
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("api.groq.com"))).toBe(true);

    await generateSpeech("Second question?", "diana");

    // Second question went straight to Gemini — exactly one more call, and
    // not to Groq. This is the whole point: no wasted round-trip (up to 15s,
    // times the chunk count) on the critical path of every later question.
    const newCalls = fetchMock.mock.calls.slice(afterFirst);
    expect(newCalls).toHaveLength(1);
    expect(String(newCalls[0][0])).toContain("generativelanguage.googleapis.com");
  });

  it("still tries Groq mid-cooldown when Gemini isn't configured", async () => {
    const fetchMock = stubGroq429ThenGemini();
    vi.stubGlobal("fetch", fetchMock);
    await generateSpeech("First question?", "diana"); // opens the breaker

    delete process.env.GEMINI_API_KEY;
    // A wasted round-trip beats refusing to try the only provider there is.
    await expect(generateSpeech("Second question?", "diana")).rejects.toThrow(/Groq TTS error 429/);
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain("api.groq.com");
  });
});

describe("ttsCacheKey", () => {
  it("is stable for the same question and voice, and differs across either", async () => {
    const { ttsCacheKey } = await import("@/lib/text-to-speech");
    const a = ttsCacheKey("Tell me about yourself.", "diana");
    expect(ttsCacheKey("Tell me about yourself.", "diana")).toBe(a);
    // Whitespace-only differences must still hit — the same question
    // regenerated by the model can pick up a trailing newline.
    expect(ttsCacheKey("  Tell me about yourself.  ", "diana")).toBe(a);
    expect(ttsCacheKey("Tell me about yourself.", "troy")).not.toBe(a);
    expect(ttsCacheKey("Why this role?", "diana")).not.toBe(a);
  });

  it("normalises an unknown voice to the default, so it can't fragment the cache", async () => {
    const { ttsCacheKey } = await import("@/lib/text-to-speech");
    expect(ttsCacheKey("Hello.", "not-a-voice")).toBe(ttsCacheKey("Hello.", "diana"));
  });
});
