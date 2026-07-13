import Groq from "groq-sdk";

// Single shared AI client for the whole app. Every AI feature (resume
// analyzer, cover letter generator, AI coach) should import from this file
// instead of instantiating its own client. That way switching providers in
// the future means editing this file only, not every route.
//
// Requires GROQ_API_KEY in .env — get one at https://console.groq.com/keys

const DEFAULT_MODEL = "llama-3.3-70b-versatile";

let client: Groq | null = null;

function getClient(): Groq {
  if (!client) {
    client = new Groq({ apiKey: process.env.GROQ_API_KEY });
  }
  return client;
}

/** True once GROQ_API_KEY is configured. Routes should check this before calling the AI helpers below. */
export function isAiConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY);
}

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/**
 * Plain-text chat completion (e.g. the AI Coach).
 */
export async function generateChatReply(
  messages: ChatMessage[],
  options?: { model?: string }
): Promise<string> {
  const groq = getClient();
  const completion = await groq.chat.completions.create({
    model: options?.model ?? DEFAULT_MODEL,
    messages,
  });
  return completion.choices[0]?.message?.content?.trim() || "";
}

/**
 * JSON-mode chat completion (e.g. the Resume Analyzer). The caller is
 * responsible for validating the shape of the parsed result.
 */
export async function generateJson<T = unknown>(
  messages: ChatMessage[],
  options?: { model?: string }
): Promise<T> {
  const groq = getClient();
  const completion = await groq.chat.completions.create({
    model: options?.model ?? DEFAULT_MODEL,
    response_format: { type: "json_object" },
    messages,
  });
  const raw = completion.choices[0]?.message?.content || "{}";
  return JSON.parse(raw) as T;
}
