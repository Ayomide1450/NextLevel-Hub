import Groq from "groq-sdk";

// Speech-to-text for the AI Voice Interview feature — deliberately a thin,
// single-provider wrapper, NOT routed through the generateChatReply/
// generateJson fallback chain in src/lib/ai.ts: Gemini/OpenRouter/Mistral
// aren't wired for audio transcription here, only Groq's Whisper endpoint
// is. This means the feature is unavailable whenever GROQ_API_KEY
// specifically is unset, even if another provider is configured for
// everything else — isSpeechToTextConfigured() exists so callers can
// surface that distinction clearly instead of a generic "AI unavailable."

const MODEL = "whisper-large-v3";

let groqClient: Groq | null = null;
function getGroqClient(): Groq {
  if (!groqClient) groqClient = new Groq({ apiKey: process.env.GROQ_API_KEY });
  return groqClient;
}

export function isSpeechToTextConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY);
}

/**
 * Transcribes one full answer clip (recorded client-side as a single
 * MediaRecorder blob, not a live stream). Throws on failure — callers
 * catch and translate to a clean 502, same pattern as generateChatReply
 * callers in the coach/resume routes.
 */
export async function transcribeAudio(file: File | Blob): Promise<string> {
  const client = getGroqClient();
  const result = await client.audio.transcriptions.create({
    file: file as File,
    model: MODEL,
    response_format: "text",
  });
  const text = typeof result === "string" ? result : (result as unknown as { text: string }).text;
  return text.trim();
}
