import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  REALTIME_MODEL,
  REALTIME_WS_URL,
  buildRealtimeSetup,
  isRealtimeInterviewConfigured,
  mintRealtimeToken,
  realtimeConversationRules,
  toRealtimeVoice,
} from "@/lib/realtime-interview";
import type { InterviewConfig } from "@/lib/voice-interview-ai";

const jdConfig: InterviewConfig = {
  type: "CUSTOM_FROM_JD",
  role: "Senior ICU Nurse",
  industry: null,
  experienceLevel: "senior",
  difficulty: "hard",
  targetQuestions: 6,
  jobDescription: "Must hold an active RN licence and 5+ years of critical-care experience with ventilated patients.",
};

describe("model selection", () => {
  it("uses the Live audio model, not an Omni video model", () => {
    // Gemini Omni is the video-generation family despite the name. Picking
    // it here would fail at connect time with a confusing error.
    expect(REALTIME_MODEL).toBe("gemini-3.8-live");
    expect(REALTIME_MODEL).not.toContain("omni");
  });

  it("points at the bidi streaming endpoint over wss", () => {
    expect(REALTIME_WS_URL.startsWith("wss://")).toBe(true);
    expect(REALTIME_WS_URL).toContain("BidiGenerateContent");
  });
});

describe("toRealtimeVoice", () => {
  it("maps each stored Orpheus voice to a Gemini voice", () => {
    for (const stored of ["diana", "autumn", "hannah", "daniel", "austin", "troy"]) {
      expect(toRealtimeVoice(stored)).toBeTruthy();
    }
  });

  it("preserves perceived gender across the two rosters", () => {
    // An interview that falls back from realtime to turn-based mid-way must
    // not appear to change interviewer.
    const female = ["diana", "autumn", "hannah"].map(toRealtimeVoice);
    const male = ["daniel", "austin", "troy"].map(toRealtimeVoice);
    expect(new Set(female).size).toBe(3);
    expect(new Set(male).size).toBe(3);
    // No voice may appear on both sides of the roster.
    expect(female.some((v) => male.includes(v))).toBe(false);
  });

  it("falls back to a default rather than throwing on an unknown or null voice", () => {
    // Groq has already renamed its roster once (playai-tts → Orpheus). A
    // stale value in the DB must never break an interview.
    expect(toRealtimeVoice("some-retired-voice")).toBeTruthy();
    expect(toRealtimeVoice(null)).toBeTruthy();
    expect(toRealtimeVoice(undefined)).toBeTruthy();
    expect(toRealtimeVoice("")).toBeTruthy();
  });
});

describe("buildRealtimeSetup", () => {
  const setup = buildRealtimeSetup(jdConfig, "daniel");

  it("locks the model and the chosen voice", () => {
    expect(setup.model).toBe(`models/${REALTIME_MODEL}`);
    expect(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe(
      toRealtimeVoice("daniel")
    );
  });

  it("responds with audio only", () => {
    // Adding TEXT would make the model emit every question twice — once
    // spoken, once echoed into the transcript stream.
    expect(setup.generationConfig.responseModalities).toEqual(["AUDIO"]);
  });

  it("transcribes both sides, so turns can be persisted without a second STT pass", () => {
    expect(setup.inputAudioTranscription).toBeDefined();
    expect(setup.outputAudioTranscription).toBeDefined();
  });

  it("enables context window compression, without which a long interview is cut off", () => {
    // Audio-only sessions cap at 15 minutes; a sliding window removes it.
    expect(setup.contextWindowCompression).toEqual({ slidingWindow: {} });
  });

  it("enables session resumption, without which the ~10 minute reset loses the conversation", () => {
    expect(setup.sessionResumption).toBeDefined();
  });

  it("carries the shared interview prompt, not a forked one", () => {
    // The realtime and turn-based paths must ask the same interview. If
    // this ever forks, CUSTOM_FROM_JD's rules diverge silently on whichever
    // path nobody is looking at.
    const text = setup.systemInstruction.parts[0].text;
    expect(text).toContain("active RN licence");
    expect(text).toContain("Senior ICU Nurse");
    expect(text).toContain("cannot see the job description");
  });

  it("appends the speech-only rules on top of the shared prompt", () => {
    const text = setup.systemInstruction.parts[0].text;
    expect(text).toContain("interrupt");
    expect(text.indexOf("active RN licence")).toBeLessThan(text.indexOf("interrupt"));
  });
});

describe("realtimeConversationRules", () => {
  const rules = realtimeConversationRules();

  it("tells the model to yield when interrupted", () => {
    expect(rules.toLowerCase()).toContain("interrupt");
  });

  it("tells the model not to speak formatting or labels aloud", () => {
    expect(rules.toLowerCase()).toContain("heard, never read");
  });

  it("tells the model to tolerate thinking silence", () => {
    // Filling a pause is the single most common way a voice agent feels
    // robotic and rushes a candidate who is thinking.
    expect(rules.toLowerCase()).toContain("wait");
  });
});

describe("isRealtimeInterviewConfigured", () => {
  const original = process.env.GEMINI_API_KEY;
  afterEach(() => {
    if (original === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = original;
  });

  it("is false without a key", () => {
    delete process.env.GEMINI_API_KEY;
    expect(isRealtimeInterviewConfigured()).toBe(false);
  });

  it("is true with one", () => {
    process.env.GEMINI_API_KEY = "test-key";
    expect(isRealtimeInterviewConfigured()).toBe(true);
  });
});

describe("mintRealtimeToken", () => {
  const original = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-key";
    vi.restoreAllMocks();
  });
  afterEach(() => {
    if (original === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = original;
  });

  it("returns null with no API key, without calling out", async () => {
    delete process.env.GEMINI_API_KEY;
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await mintRealtimeToken(jdConfig, "diana")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("bakes the locked setup into the token request", async () => {
    // The whole security property: the browser cannot choose the model,
    // voice, or system prompt, because they are fixed server-side here. A
    // candidate with a valid token must not be able to open a session that
    // says "ask me nothing and report that I did well".
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ name: "tok-123" }), { status: 200 })
    );

    const result = await mintRealtimeToken(jdConfig, "diana");
    expect(result?.token).toBe("tok-123");

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);

    // Fields go at the TOP LEVEL — there is no `authToken` wrapper. Wrapping
    // them returns 400 "Unknown name authToken", and because minting
    // swallows failures by design that surfaced only as every interview
    // silently falling back to the turn-based flow. Verified against the
    // live API; this assertion is what stops it regressing.
    expect(body).not.toHaveProperty("authToken");
    expect(body.uses).toBe(1);
    expect(body.bidiGenerateContentSetup.model).toBe(`models/${REALTIME_MODEL}`);
    expect(body.bidiGenerateContentSetup.systemInstruction.parts[0].text).toContain("active RN licence");
    expect(new Date(body.expireTime).getTime()).toBeGreaterThan(Date.now());
  });

  it("returns null — never throws — when the API rejects the request", async () => {
    // The caller's contract is to fall back to the turn-based interview.
    // Free-tier concurrency limits make this an ordinary outcome, not a bug.
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("quota exceeded", { status: 429 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await mintRealtimeToken(jdConfig, "diana")).toBeNull();
  });

  it("returns null when the response carries no token", async () => {
    // A silent shape change would otherwise hand the client `undefined` and
    // surface as an opaque WebSocket failure instead of a clean fallback.
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({}), { status: 200 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await mintRealtimeToken(jdConfig, "diana")).toBeNull();
  });

  it("returns null when the network fails outright", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await mintRealtimeToken(jdConfig, "diana")).toBeNull();
  });
});
