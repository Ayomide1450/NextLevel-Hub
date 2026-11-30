// Text-to-speech for the AI Voice Interview feature — reads interview
// questions aloud with a real AI voice instead of the browser's built-in
// speechSynthesis (which is free but robotic, and defaults to whatever
// voice the OS ships — usually a flat male voice on Windows/Chrome, with
// no way to pick a better one).
//
// Deliberately a thin audio-specific wrapper, NOT routed through the
// generateChatReply/generateJson fallback chain in src/lib/ai.ts — same
// reasoning as speech-to-text.ts. Groq Orpheus is primary; on failure,
// generateSpeech() retries via Gemini 3.8 Flash TTS when GEMINI_API_KEY is
// set. isTextToSpeechConfigured() lets callers surface that distinction
// instead of a generic "AI unavailable."
//
// Uses plain fetch rather than the groq-sdk package: the installed SDK
// version (see package.json) predates Groq's audio.speech endpoint, and a
// raw REST call is all this needs — same "fetch is enough" reasoning
// src/lib/ai.ts already uses for Gemini/OpenRouter/Mistral.
//
// Model: canopylabs/orpheus-v1-english (Groq-hosted Canopy Labs Orpheus).
// Was originally built against Groq's `playai-tts` model, which Groq
// deprecated and migrated everyone off of platform-wide in favor of
// Orpheus — swapped before this ever shipped to production. Uses the same
// GROQ_API_KEY already used for chat + Whisper.
//
// Orpheus caps a single request's `input` at 200 characters — interview
// questions can run up to ~40 words (voice-interview-ai.ts's own prompt
// budget), comfortably over that in a good fraction of cases. Rather than
// silently failing (or falling back to the robotic browser voice) on every
// question that happens to run long, splitTextForTts() below breaks the
// question into <=200-char, sentence-respecting pieces, synthesizes each
// separately, and concatWav() stitches the resulting WAV clips into one
// buffer the caller can play as a single, seamless clip.

import { createHash } from "crypto";
import { isValidVoice, DEFAULT_VOICE } from "@/lib/tts-voices";
import { getCachedTtsAudio, putCachedTtsAudio } from "@/lib/supabase";

const TTS_URL = "https://api.groq.com/openai/v1/audio/speech";
const MODEL = "canopylabs/orpheus-v1-english";
const MAX_CHARS_PER_REQUEST = 200;
const GEMINI_TTS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMINI_TTS_MODEL = "gemini-3.8-flash-tts";
const GEMINI_VOICES: Record<string, string> = {
  diana: "Kore",
  autumn: "Sulafat",
  hannah: "Laomedeia",
  daniel: "Fenrir",
  austin: "Orus",
  troy: "Charon",
};

export function isTextToSpeechConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY || process.env.GEMINI_API_KEY);
}

function pcmToWav(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(24000, 24);
  header.writeUInt32LE(48000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function decodeGeminiAudio(encoded: string): Buffer {
  const audio = Buffer.from(encoded, "base64");
  if (audio.toString("ascii", 0, 4) === "RIFF" && audio.toString("ascii", 8, 12) === "WAVE") return audio;
  return pcmToWav(audio);
}

async function synthesizeWithGemini(text: string, voice: string): Promise<Buffer> {
  const res = await fetch(GEMINI_TTS_URL, {
    method: "POST",
    headers: {
      "x-goog-api-key": process.env.GEMINI_API_KEY ?? "",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: GEMINI_TTS_MODEL,
      input: [{ type: "user_input", content: [{ type: "text", text }] }],
      response_format: { type: "audio" },
      generation_config: { speech_config: [{ voice: GEMINI_VOICES[voice] ?? "Kore" }] },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    if (res.status === 429) {
      const body = await res.text().catch(() => "");
      const cooldownMs = parseGroqRetryAfterMs(body, res.headers?.get?.("retry-after") ?? null);
      geminiCooldownUntil = Date.now() + cooldownMs;
      console.warn(`Gemini TTS quota hit — skipping Gemini for ${Math.round(cooldownMs / 1000)}s.`);
    }
    throw new Error(`Gemini TTS error ${res.status}`);
  }
  const data = await res.json();
  const steps = Array.isArray(data?.steps) ? data.steps : [];
  let encoded: string | undefined;
  for (const step of steps) {
    const parts = Array.isArray(step?.content) ? step.content : [];
    for (const part of parts) {
      if (part?.type === "audio" && typeof part.data === "string") encoded = part.data;
    }
  }
  if (!encoded) throw new Error("Gemini TTS returned no audio.");
  return decodeGeminiAudio(encoded);
}

// If a voice ID in tts-voices.ts ever gets renamed/retired on Groq's side,
// generateSpeech() below simply throws and the caller falls back to
// browser speechSynthesis — a stale entry degrades gracefully, it never
// breaks the interview.

/**
 * Splits text into pieces that each fit Orpheus's 200-char input cap,
 * breaking on sentence boundaries where possible so no clip cuts off
 * mid-thought. A single sentence longer than the cap (rare for this app's
 * "under 40 words" question prompts, but not impossible) is hard-split on
 * word boundaries as a last resort.
 */
export function splitTextForTts(text: string, maxChars: number = MAX_CHARS_PER_REQUEST): string[] {
  const sentences = text.match(/[^.!?]+[.!?]*\s*/g) || [text];
  const chunks: string[] = [];
  let current = "";

  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };

  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;

    if (sentence.length > maxChars) {
      // A single sentence overflows the cap on its own — hard-split it on
      // word boundaries rather than dropping it or truncating meaning.
      flush();
      let piece = "";
      for (const word of sentence.split(" ")) {
        const candidate = piece ? `${piece} ${word}` : word;
        if (candidate.length > maxChars) {
          if (piece) chunks.push(piece);
          piece = word;
        } else {
          piece = candidate;
        }
      }
      if (piece) current = piece;
      continue;
    }

    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length > maxChars) {
      flush();
      current = sentence;
    } else {
      current = candidate;
    }
  }
  flush();

  return chunks.length > 0 ? chunks : [text.slice(0, maxChars)];
}

// --- Groq quota circuit breaker ---
//
// Orpheus on the free `on_demand` tier has a tokens-per-DAY ceiling (3600 at
// time of writing — roughly 15 candidates' worth of questions), and once it's
// gone every further request 429s. Without a breaker each of those costs a
// full round-trip (up to the 15s timeout, times the number of 200-char
// chunks a question splits into) before Gemini is even tried, which on a day
// with a dozen concurrent interviews is pure added latency on the critical
// path of every single question.
//
// Module scope, so it's per-Vercel-instance rather than global — Fluid
// Compute reuses instances across requests, so one 429 spares every later
// request handled by that instance. Deliberately NOT DB-backed: this is a
// latency optimization, and the correctness path (fall back to Gemini, then
// to the browser voice) already holds without it. A shared breaker would
// mean a DB write on the hot path to save a round-trip.
let groqCooldownUntil = 0;

// Gemini needs the same treatment, and for a sharper reason: once Groq's
// daily quota is gone EVERY request falls through to Gemini, so Gemini hits
// its own ceiling next and the chain ends up paying two failed round-trips
// per question before reaching the browser voice. Tracked separately because
// the two providers' quotas reset independently.
let geminiCooldownUntil = 0;

// A per-minute/per-token-bucket 429 tells us exactly how long to wait. A
// per-DAY one is telling us the quota is gone until the daily reset, and
// honouring its short "try again in 1m36s" just means 429-ing again a minute
// later, all day. Backs off hard on TPD, honours the stated delay otherwise.
const TPD_COOLDOWN_MS = 30 * 60 * 1000;
const MAX_COOLDOWN_MS = 60 * 60 * 1000;

export function parseGroqRetryAfterMs(body: string, retryAfterHeader?: string | null): number {
  const isDailyLimit = /tokens per day|\bTPD\b/i.test(body);
  if (isDailyLimit) return TPD_COOLDOWN_MS;

  const header = Number(retryAfterHeader);
  if (Number.isFinite(header) && header > 0) return Math.min(header * 1000, MAX_COOLDOWN_MS);

  // e.g. "Please try again in 1m36s" / "in 7.66s"
  const match = body.match(/try again in\s+(?:(\d+)m)?\s*([\d.]+)?s/i);
  if (match) {
    const minutes = match[1] ? parseInt(match[1], 10) : 0;
    const seconds = match[2] ? parseFloat(match[2]) : 0;
    const ms = Math.ceil((minutes * 60 + seconds) * 1000);
    if (ms > 0) return Math.min(ms, MAX_COOLDOWN_MS);
  }
  return 60_000;
}

/** Exposed for tests — the breakers are module state by design (see above). */
export function __resetGroqCooldown(): void {
  groqCooldownUntil = 0;
  geminiCooldownUntil = 0;
}

async function synthesizeChunk(text: string, voice: string): Promise<Buffer> {
  const res = await fetch(TTS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      voice: isValidVoice(voice) ? voice : DEFAULT_VOICE,
      input: text,
      response_format: "wav",
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 429) {
      // Optional-chained: a real fetch Response always has headers, but this
      // must not be the line that turns a recoverable 429 into a TypeError
      // and skips opening the breaker.
      const cooldownMs = parseGroqRetryAfterMs(body, res.headers?.get?.("retry-after") ?? null);
      groqCooldownUntil = Date.now() + cooldownMs;
      console.warn(`Groq TTS quota hit — skipping Groq for ${Math.round(cooldownMs / 1000)}s, using Gemini.`);
    }
    throw new Error(`Groq TTS error ${res.status}${body ? `: ${body.slice(0, 300)}` : ""}`);
  }

  const arrayBuffer = await res.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

/** One parsed canonical WAV file's format ("fmt ") chunk and raw sample ("data") chunk. */
function parseWav(buf: Buffer): { fmtChunk: Buffer; data: Buffer } {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Groq TTS returned a non-WAV response — can't concatenate.");
  }
  let offset = 12;
  let fmtChunk: Buffer | null = null;
  let data: Buffer | null = null;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkSize;
    if (chunkId === "fmt ") fmtChunk = buf.subarray(chunkStart, chunkEnd);
    else if (chunkId === "data") data = buf.subarray(chunkStart, chunkEnd);
    offset = chunkEnd + (chunkSize % 2); // RIFF chunks are word-aligned (padded to an even size)
  }
  if (!fmtChunk || !data) throw new Error("Malformed WAV from Groq TTS — missing fmt or data chunk.");
  return { fmtChunk, data };
}

function buildWav(fmtChunk: Buffer, data: Buffer): Buffer {
  const riffHeader = Buffer.alloc(12);
  riffHeader.write("RIFF", 0, "ascii");
  riffHeader.writeUInt32LE(4 + (8 + fmtChunk.length) + (8 + data.length), 4);
  riffHeader.write("WAVE", 8, "ascii");

  const fmtHeader = Buffer.alloc(8);
  fmtHeader.write("fmt ", 0, "ascii");
  fmtHeader.writeUInt32LE(fmtChunk.length, 4);

  const dataHeader = Buffer.alloc(8);
  dataHeader.write("data", 0, "ascii");
  dataHeader.writeUInt32LE(data.length, 4);

  return Buffer.concat([riffHeader, fmtHeader, fmtChunk, dataHeader, data]);
}

/**
 * Concatenates multiple WAV clips (assumed to share the same format — true
 * here, since every chunk comes from the same model+voice request) into
 * one seamless WAV buffer by stitching their raw sample data together
 * under a single header, rather than naively concatenating whole files
 * (which would produce a file with multiple invalid embedded RIFF headers
 * that most players either reject or only play the first clip of).
 */
export function concatWav(buffers: Buffer[]): Buffer {
  if (buffers.length === 1) return buffers[0];
  const parsed = buffers.map(parseWav);
  return buildWav(parsed[0].fmtChunk, Buffer.concat(parsed.map((p) => p.data)));
}

/**
 * Synthesizes one question's audio (a short clip, never the whole
 * interview) as a single WAV buffer, transparently chunking text over
 * Orpheus's 200-char cap and stitching the results back together. Throws
 * on failure — callers catch and fall back to browser speechSynthesis,
 * same pattern as every other AI call site in this app degrading rather
 * than breaking the page.
 */
export async function generateSpeech(text: string, voice: string): Promise<Buffer> {
  // Cache first. The same interview question in the same voice produces
  // byte-identical audio, and HR questions repeat heavily across candidates,
  // so this is where almost all of the saved quota comes from — not from the
  // breakers below, which only avoid wasted round-trips once quota is
  // already gone.
  const cacheKey = ttsCacheKey(text, voice);
  // Guarded at the call site as well as inside the helper: this is a quota
  // optimization and TTS already degrades to the browser voice, so a storage
  // outage must never be the reason an interview loses its voice.
  const cached = await getCachedTtsAudio(cacheKey).catch(() => null);
  if (cached && cached.length > 0) return cached;

  const audio = await synthesize(text, voice);
  // Fire-and-forget: a candidate must never wait on a cache write, and a
  // storage failure must never fail a synthesis that already succeeded.
  void putCachedTtsAudio(cacheKey, audio);
  return audio;
}

/** Stable cache key — same question, same voice, same bytes. */
export function ttsCacheKey(text: string, voice: string): string {
  const resolvedVoice = isValidVoice(voice) ? voice : DEFAULT_VOICE;
  return createHash("sha256").update(`${resolvedVoice}::${text.trim()}`).digest("hex");
}

async function synthesize(text: string, voice: string): Promise<Buffer> {
  const now = Date.now();
  // A provider is skipped while its breaker is open ONLY if there's another
  // one left to try. With no alternative configured (or both cooling down) we
  // still attempt the call: a wasted round-trip beats refusing to try at all,
  // and quotas sometimes reset earlier than the advertised window.
  const groqReady = Boolean(process.env.GROQ_API_KEY);
  const geminiReady = Boolean(process.env.GEMINI_API_KEY);
  const groqCoolingDown = now < groqCooldownUntil;
  const geminiCoolingDown = now < geminiCooldownUntil;

  const trySkippingGroq = groqCoolingDown && geminiReady && !geminiCoolingDown;

  if (groqReady && !trySkippingGroq) {
    try {
      const chunks = splitTextForTts(text);
      const clips: Buffer[] = [];
      for (const chunk of chunks) {
        clips.push(await synthesizeChunk(chunk, voice));
      }
      return concatWav(clips);
    } catch (err) {
      if (!geminiReady) throw err;
      console.error("Groq TTS failed, trying Gemini:", err);
    }
  }

  if (!geminiReady) throw new Error("No text-to-speech provider is configured.");
  return synthesizeWithGemini(text, voice);
}
