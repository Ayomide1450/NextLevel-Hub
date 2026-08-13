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

import { isValidVoice, DEFAULT_VOICE } from "@/lib/tts-voices";

const TTS_URL = "https://api.groq.com/openai/v1/audio/speech";
const MODEL = "canopylabs/orpheus-v1-english";
const MAX_CHARS_PER_REQUEST = 200;

export function isTextToSpeechConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY);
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
  const chunks = splitTextForTts(text);
  const clips: Buffer[] = [];
  for (const chunk of chunks) {
    // Sequential, not Promise.all: interview questions are short enough
    // that this is rarely more than one or two chunks, and sequential
    // calls are gentler on Groq's per-key rate limit than a burst.
    clips.push(await synthesizeChunk(chunk, voice));
  }
  return concatWav(clips);
}
