import { describe, it, expect } from "vitest";
import { VOICES, DEFAULT_VOICE, isValidVoice } from "@/lib/tts-voices";

describe("tts-voices", () => {
  it("DEFAULT_VOICE is one of the offered VOICES", () => {
    expect(VOICES.some((v) => v.id === DEFAULT_VOICE)).toBe(true);
  });

  it("isValidVoice accepts every id in VOICES", () => {
    for (const v of VOICES) {
      expect(isValidVoice(v.id)).toBe(true);
    }
  });

  it("isValidVoice rejects anything not in the roster", () => {
    expect(isValidVoice("Nonexistent-Voice")).toBe(false);
    expect(isValidVoice("")).toBe(false);
    expect(isValidVoice("celeste-playai")).toBe(false); // case-sensitive — must match the real Groq voice id exactly
  });

  it("has at least one male and one female voice", () => {
    expect(VOICES.some((v) => v.gender === "female")).toBe(true);
    expect(VOICES.some((v) => v.gender === "male")).toBe(true);
  });
});
