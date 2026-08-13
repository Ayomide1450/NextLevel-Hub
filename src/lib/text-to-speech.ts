// Text-to-speech for the AI Voice Interview feature — reads interview
// questions aloud with a real AI voice instead of the browser's built-in
// speechSynthesis (which is free but robotic, and defaults to whatever
// voice the OS ships — usually a flat male voice on Windows/Chrome, with
// no way to pick a better one).
//
// Deliberately a thin, single-provider wrapper, NOT routed through the
// generateChatReply/generateJson fallback chain in src/lib/ai.ts — same
// reasoning as speech-to-text.ts: only Groq is wired for audio here.
// isTextToSpeechConfigured() lets callers surface that distinction instead
// of a generic "AI unavailable."
//
// Uses plain fetch rather than the groq-sdk package: the installed SDK
// version (see package.json) predates Groq's audio.speech endpoint, and a
// raw REST call is all this needs — same "fetch is enough" reasoning
// src/lib/ai.ts already uses for Gemini/OpenRouter/Mistral.
//
// Model: playai-tts (Groq's PlayAI-powered English TTS). Requires the same
// GROQ_API_KEY already used for chat + Whisper, but PlayAI TTS specifically
// needs to be enabled for that key on console.groq.com (Playground ->
// Terms acceptance) the first time it's used — a 400/403 from Groq here
// most likely means that hasn't happened yet, not a code bug.

import { isValidVoice, DEFAULT_VOICE } from "@/lib/tts-voices";

const TTS_URL = "https://api.groq.com/openai/v1/audio/speech";
const MODEL = "playai-tts";

export function isTextToSpeechConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY);
}

// If a voice ID in tts-voices.ts ever gets renamed/retired on Groq's side,
// generateSpeech() below simply throws and the caller falls back to
// browser speechSynthesis — a stale entry degrades gracefully, it never
// breaks the interview.

/**
 * Synthesizes one question's audio (a short clip, never the whole
 * interview) as a WAV buffer. Throws on failure — callers catch and fall
 * back to browser speechSynthesis, same pattern as every other AI call
 * site in this app degrading rather than breaking the page.
 */
export async function generateSpeech(text: string, voice: string): Promise<Buffer> {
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
    throw new Error(`Groq TTS error ${res.status}${body ? `: ${body.slice(0, 300)}` : ""}`);
  }

  const arrayBuffer = await res.arrayBuffer();
  return Buffer.from(arrayBuffer);
}
