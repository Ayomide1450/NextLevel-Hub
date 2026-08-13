import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateSpeech, isTextToSpeechConfigured } from "@/lib/text-to-speech";

describe("isTextToSpeechConfigured", () => {
  const original = process.env.GROQ_API_KEY;
  afterEach(() => {
    process.env.GROQ_API_KEY = original;
  });

  it("is true only when GROQ_API_KEY is set", () => {
    process.env.GROQ_API_KEY = "test-key";
    expect(isTextToSpeechConfigured()).toBe(true);
    delete process.env.GROQ_API_KEY;
    expect(isTextToSpeechConfigured()).toBe(false);
  });
});

describe("generateSpeech", () => {
  beforeEach(() => {
    process.env.GROQ_API_KEY = "test-key";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the raw audio bytes on a successful call, falling back to the default voice for an unknown id", async () => {
    let sentBody: Record<string, unknown> = {};
    const fakeAudio = new Uint8Array([1, 2, 3, 4]).buffer;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        sentBody = JSON.parse(init.body as string);
        return {
          ok: true,
          arrayBuffer: async () => fakeAudio,
        } as unknown as Response;
      })
    );

    const result = await generateSpeech("Tell me about yourself.", "Not-A-Real-Voice");

    expect(Buffer.compare(result, Buffer.from(fakeAudio))).toBe(0);
    expect(sentBody.voice).toBe("Celeste-PlayAI"); // invalid voice silently falls back to the default, never sent as-is
    expect(sentBody.input).toBe("Tell me about yourself.");
    expect(sentBody.model).toBe("playai-tts");
  });

  it("throws with the upstream status when Groq returns a non-OK response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 400,
        text: async () => "voice not enabled for this account",
      } as unknown as Response))
    );

    await expect(generateSpeech("Tell me about yourself.", "Celeste-PlayAI")).rejects.toThrow(/400/);
  });
});
