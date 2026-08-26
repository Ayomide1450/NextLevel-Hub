import Groq from "groq-sdk";

// Multi-provider AI abstraction with automatic fallback. Every AI feature
// (resume analyzer, cover letter generator, AI coach) imports from this file
// instead of talking to a provider directly — that's what makes the fallback
// chain possible without touching every route individually.
//
// Order: Groq (primary, fast + generous free tier) -> Gemini -> OpenRouter
// -> Mistral. Each is skipped entirely if its API key isn't set — so with
// only GROQ_API_KEY configured (today's setup), behavior is identical to
// before. Add any of the other three keys and that provider activates
// automatically as a fallback, with zero code changes needed.
//
// Deliberately built on plain `fetch` for Gemini/OpenRouter/Mistral rather
// than their SDKs — this environment can't run `npm install`, and a REST
// call is all any of them actually need.
//
// Keys, each free-tier, get one from:
//   GROQ_API_KEY        https://console.groq.com/keys
//   GEMINI_API_KEY       https://aistudio.google.com/apikey
//   OPENROUTER_API_KEY   https://openrouter.ai/keys  (use a ":free" model)
//   MISTRAL_API_KEY      https://console.mistral.ai/api-keys

// Model ids drift as providers deprecate/rename models out from under a
// hardcoded string — this exact thing happened (see handoff.md Round 35):
// llama-3.3-70b-versatile and the rest of Groq's Llama 3.x lineup were
// removed entirely, gemini-1.5-flash was sunset, and OpenRouter's free
// meta-llama/llama-3.1-8b-instruct:free listing disappeared — all three
// primary/fallback providers were silently 404ing and every request was
// quietly landing on Mistral, the last-resort 4th provider, with nothing
// surfacing the failure short of reading server logs. Re-verify against
// each provider's live model list if this starts happening again:
//   Groq:       GET https://api.groq.com/openai/v1/models
//   Gemini:     GET https://generativelanguage.googleapis.com/v1beta/models?key=...
//   OpenRouter: GET https://openrouter.ai/api/v1/models (filter id ending ":free")
const GROQ_MODEL = "openai/gpt-oss-120b";
const GEMINI_MODEL = "gemini-flash-latest"; // Google's own rolling alias for the current recommended Flash model — avoids re-pinning to a version number that gets deprecated later
const OPENROUTER_MODEL = "google/gemma-4-31b-it:free";
const MISTRAL_MODEL = "mistral-small-latest";

let groqClient: Groq | null = null;
function getGroqClient(): Groq {
  if (!groqClient) groqClient = new Groq({ apiKey: process.env.GROQ_API_KEY });
  return groqClient;
}

export function isAiConfigured(): boolean {
  return Boolean(
    process.env.GROQ_API_KEY || process.env.GEMINI_API_KEY || process.env.OPENROUTER_API_KEY || process.env.MISTRAL_API_KEY
  );
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

type Provider = {
  name: string;
  configured: () => boolean;
  chat: (messages: ChatMessage[], jsonMode: boolean) => Promise<string>;
};

async function callGroq(messages: ChatMessage[], jsonMode: boolean): Promise<string> {
  const completion = await getGroqClient().chat.completions.create({
    model: GROQ_MODEL,
    messages,
    ...(jsonMode ? { response_format: { type: "json_object" as const } } : {}),
  });
  return completion.choices[0]?.message?.content?.trim() || "";
}

async function callGemini(messages: ChatMessage[], jsonMode: boolean): Promise<string> {
  // Gemini has no "system" role — fold it into the first user turn instead.
  const systemMsg = messages.find((m) => m.role === "system");
  const rest = messages.filter((m) => m.role !== "system");
  const contents = rest.map((m, i) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: i === 0 && systemMsg ? `${systemMsg.content}\n\n${m.content}` : m.content }],
  }));

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${process.env.GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents,
        ...(jsonMode ? { generationConfig: { responseMimeType: "application/json" } } : {}),
      }),
    }
  );
  if (!res.ok) throw new Error(`Gemini error ${res.status}`);
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
}

async function callOpenAiCompatible(
  url: string,
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  jsonMode: boolean,
  extraHeaders?: Record<string, string>
): Promise<string> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      messages,
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  if (!res.ok) throw new Error(`${url} error ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || "";
}

const PROVIDERS: Provider[] = [
  { name: "groq", configured: () => Boolean(process.env.GROQ_API_KEY), chat: callGroq },
  { name: "gemini", configured: () => Boolean(process.env.GEMINI_API_KEY), chat: callGemini },
  {
    name: "openrouter",
    configured: () => Boolean(process.env.OPENROUTER_API_KEY),
    chat: (messages, jsonMode) =>
      callOpenAiCompatible(
        "https://openrouter.ai/api/v1/chat/completions",
        process.env.OPENROUTER_API_KEY!,
        OPENROUTER_MODEL,
        messages,
        jsonMode,
        { "HTTP-Referer": process.env.NEXTAUTH_URL || "http://localhost:3000", "X-Title": "NextLevel Hub" }
      ),
  },
  {
    name: "mistral",
    configured: () => Boolean(process.env.MISTRAL_API_KEY),
    chat: (messages, jsonMode) =>
      callOpenAiCompatible("https://api.mistral.ai/v1/chat/completions", process.env.MISTRAL_API_KEY!, MISTRAL_MODEL, messages, jsonMode),
  },
];

async function chatWithFallback(messages: ChatMessage[], jsonMode: boolean): Promise<string> {
  const available = PROVIDERS.filter((p) => p.configured());
  if (available.length === 0) {
    throw new Error("No AI provider is configured — set at least GROQ_API_KEY.");
  }

  let lastError: unknown;
  for (const provider of available) {
    try {
      const result = await provider.chat(messages, jsonMode);
      if (result) return result;
    } catch (err) {
      console.error(`AI provider "${provider.name}" failed, trying next:`, err);
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("All configured AI providers failed.");
}

/** Plain-text chat completion (e.g. the AI Coach). Tries each configured provider in order until one succeeds. */
export async function generateChatReply(messages: ChatMessage[]): Promise<string> {
  return chatWithFallback(messages, false);
}

/** JSON-mode chat completion (e.g. the Resume Analyzer). The caller validates the parsed shape. */
export async function generateJson<T = unknown>(messages: ChatMessage[]): Promise<T> {
  const raw = await chatWithFallback(messages, true);
  return JSON.parse(raw || "{}") as T;
}
