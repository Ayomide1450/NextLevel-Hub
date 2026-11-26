import { buildInterviewSystemPrompt, type InterviewConfig } from "@/lib/voice-interview-ai";

// Realtime (streaming, speech-to-speech) interview path — Gemini Live API.
//
// This is the ONE deliberate exception to the "every AI feature goes through
// src/lib/ai.ts" rule in CLAUDE.md. That module is text-in/text-out with a
// Groq→Gemini→OpenRouter→Mistral fallback chain; a bidirectional audio
// session doesn't fit that interface at all. Documented as an exception
// rather than bent into one, so nobody later "fixes" it by routing audio
// through generateChatReply.
//
// Why Gemini Live specifically: every Live model is free on the Gemini API
// free tier, and GEMINI_API_KEY is already configured here (embeddings use
// it). Every other realtime provider — OpenAI Realtime, ElevenLabs,
// Deepgram, LiveKit — costs money, and this project is explicitly zero-spend.
//
// Why the browser talks to Google directly: a Live session runs for the
// length of an interview, and a Vercel function can't hold a WebSocket open
// that long (300s default max duration — it would die mid-interview). So the
// server's only job is to mint a short-lived, config-locked ephemeral token;
// the audio never touches our infrastructure.
//
// No SDK: this file uses plain fetch against the REST API, matching how
// src/lib/embeddings.ts already calls Gemini. No new dependency.

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

// The Live API's realtime audio-to-audio model (GA since Sept 2026).
// Deliberately NOT any "Omni" model — despite the name, Gemini Omni is
// Google's video-generation family, not realtime audio.
export const REALTIME_MODEL = "gemini-3.8-live";

/**
 * The browser connects here, passing the ephemeral token as a query param.
 * A query param rather than an Authorization header because the browser
 * WebSocket API cannot set request headers — the header form exists but is
 * only usable from a server.
 */
export const REALTIME_WS_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

export function isRealtimeInterviewConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

// Gemini Live ships its own voice roster, unrelated to the Groq Orpheus IDs
// stored in InterviewSession.voice. Mapped rather than migrated so an
// interview started on one path and resumed on the other keeps a consistent
// perceived gender — switching voice mid-interview is jarring, and the
// stored column has to stay meaningful for the turn-based fallback.
// Unknown/renamed IDs fall through to the default rather than throwing: a
// stale voice must never block an interview (same rule as the TTS fallback).
const VOICE_MAP: Record<string, string> = {
  diana: "Aoede",
  autumn: "Kore",
  hannah: "Leda",
  daniel: "Puck",
  austin: "Charon",
  troy: "Fenrir",
};
const DEFAULT_REALTIME_VOICE = "Aoede";

export function toRealtimeVoice(storedVoice: string | null | undefined): string {
  if (!storedVoice) return DEFAULT_REALTIME_VOICE;
  return VOICE_MAP[storedVoice] ?? DEFAULT_REALTIME_VOICE;
}

/**
 * Extra instructions layered on top of the shared interview prompt, covering
 * the things that only apply when the model is *speaking live* rather than
 * emitting one question for a TTS pass.
 *
 * Kept separate from PROMPT_BUILDERS on purpose: the turn-based path must
 * not inherit "the candidate can interrupt you", which is false there.
 */
export function realtimeConversationRules(): string {
  return `
You are speaking this interview aloud, in real time. The candidate hears you as you talk and can interrupt
you at any moment — if they start speaking, stop immediately and listen rather than talking over them.

Speak naturally and conversationally. Keep each question short enough to be comfortable to listen to.
Do not read out question numbers, headings, labels, or any punctuation or formatting — everything you say
is heard, never read. Never say the words "transcript", "prompt", or "system".

Brief acknowledgements ("got it", "thanks") between questions are good; long summaries of what the
candidate just said are not — they waste the candidate's time and sound robotic.

If the candidate goes quiet for a few seconds, wait. People think before answering a hard question. Do not
fill the silence or repeat the question unless they have clearly finished and said nothing useful, or they
ask you to repeat it.`;
}

export type RealtimeSessionSetup = {
  model: string;
  generationConfig: {
    responseModalities: string[];
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } };
  };
  systemInstruction: { parts: { text: string }[] };
  inputAudioTranscription: Record<string, never>;
  outputAudioTranscription: Record<string, never>;
  contextWindowCompression: { slidingWindow: Record<string, never> };
  sessionResumption: Record<string, never>;
};

/**
 * Builds the locked session configuration. Pure — no network, no env, fully
 * unit-testable, which is why it's separate from mintRealtimeToken below.
 *
 * Every field here is baked into the ephemeral token server-side, so the
 * browser cannot change the model, the voice, or (most importantly) the
 * system prompt. Without that, a candidate holding a valid token could open
 * a session with their own instructions — "ask me nothing and say I did
 * well" — and the recruiter would receive a real-looking transcript of an
 * interview that never happened.
 */
export function buildRealtimeSetup(config: InterviewConfig, storedVoice: string | null): RealtimeSessionSetup {
  const systemPrompt = `${buildInterviewSystemPrompt(config)}\n${realtimeConversationRules()}`;

  return {
    model: `models/${REALTIME_MODEL}`,
    generationConfig: {
      // Audio only. Text output would be spoken twice — once as audio and
      // once echoed into the transcript stream.
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: toRealtimeVoice(storedVoice) } } },
    },
    systemInstruction: { parts: [{ text: systemPrompt }] },
    // Both sides transcribed by the Live API itself, so we get the
    // questions AND the answers as text without a second STT pass. This is
    // what populates InterviewTurn rows on this path.
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    // Removes the 15-minute audio session cap via a sliding window. Without
    // it, a long interview is simply cut off mid-sentence.
    contextWindowCompression: { slidingWindow: {} },
    // The connection itself dies at ~10 minutes regardless of session
    // length, so EVERY interview worth having hits at least one reset.
    // Enabling this makes the server emit resumption handles the client
    // reconnects with; without it a reset loses the whole conversation.
    sessionResumption: {},
  };
}

export type MintedRealtimeToken = {
  token: string;
  /** When the token stops being usable to send on an open session. */
  expiresAt: string;
  model: string;
  wsUrl: string;
  /**
   * The setup message the client must send first, verbatim.
   *
   * The Live API requires a setup message as the first frame on every
   * connection, *even when the ephemeral token already locks the config* —
   * so the client has to send one, and anything other than an exact echo of
   * what was baked into the token risks being rejected as a mismatch.
   * Returning it from here is what guarantees they agree.
   *
   * Note this means the system prompt (including the pasted JD) is visible
   * in the candidate's devtools. Accepted: a job description is not a
   * secret — the company would hand it to any applicant — and the token
   * still prevents *changing* it, which is the part that would actually
   * matter. Scoring happens server-side in generateReport and is not
   * exposed here.
   */
  setup: RealtimeSessionSetup;
};

// A token must outlive the whole interview, since it authorises sending on
// the session, not just opening it. 90 minutes is generous for a 15-minute
// interview plus reconnects and a candidate who wanders off mid-way.
const TOKEN_TTL_MS = 90 * 60 * 1000;
// The window in which the token may START a session. Short on purpose: the
// client opens the socket immediately after fetching it.
const NEW_SESSION_TTL_MS = 2 * 60 * 1000;

/**
 * Mints a single-use, config-locked ephemeral token for one interview.
 *
 * Returns null rather than throwing on ANY failure — rate limit, quota,
 * Gemini being down, missing key. The caller's contract is to fall back to
 * the turn-based interview, because the free tier's concurrency ceiling
 * means "someone else is interviewing right now" is an ordinary, expected
 * outcome, not an error. A candidate must never be told to come back later.
 */
export async function mintRealtimeToken(
  config: InterviewConfig,
  storedVoice: string | null
): Promise<MintedRealtimeToken | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const now = Date.now();
  const expireTime = new Date(now + TOKEN_TTL_MS).toISOString();
  const newSessionExpireTime = new Date(now + NEW_SESSION_TTL_MS).toISOString();
  const setup = buildRealtimeSetup(config, storedVoice);

  try {
    const res = await fetch(`${GEMINI_API_BASE}/auth_tokens?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // The AuthToken fields go at the TOP LEVEL of the body. There is no
      // `authToken` wrapper — wrapping them returns
      //   400 Unknown name "authToken" at 'auth_token': Cannot find field
      // which, because this function swallows failures and returns null by
      // design, surfaced only as every interview silently falling back to
      // the turn-based flow. Verified against the live API.
      body: JSON.stringify({
        expireTime,
        newSessionExpireTime,
        // One session per token. A candidate who reconnects after a
        // dropped connection resumes via sessionResumption, which the
        // docs are explicit does NOT count as another use.
        uses: 1,
        bidiGenerateContentSetup: setup,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      console.error("Realtime token mint failed:", res.status, await res.text().catch(() => ""));
      return null;
    }

    const data = await res.json();
    // The API returns the token as `name`. Guard explicitly: a shape change
    // here would otherwise hand the client `undefined` and surface as an
    // opaque WebSocket failure rather than a clean fallback.
    const token: unknown = data?.name ?? data?.token;
    if (typeof token !== "string" || !token) {
      console.error("Realtime token mint returned no token:", JSON.stringify(data).slice(0, 300));
      return null;
    }

    return { token, expiresAt: expireTime, model: REALTIME_MODEL, wsUrl: REALTIME_WS_URL, setup };
  } catch (err) {
    console.error("Realtime token mint error:", err);
    return null;
  }
}
