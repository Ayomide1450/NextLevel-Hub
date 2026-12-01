import Groq from "groq-sdk";

// Multi-provider AI abstraction with automatic fallback. Every AI feature
// (resume analyzer, cover letter generator, AI coach) imports from this file
// instead of talking to a provider directly — that's what makes the fallback
// chain possible without touching every route individually.
//
// Order: Groq (primary, fast + generous free tier) -> Gemini -> Cerebras ->
// Cloudflare Workers AI -> OpenRouter -> Mistral. Each is skipped entirely
// if its API key isn't set, so adding a key activates that provider as a
// fallback with zero code changes elsewhere.
//
// Deliberately built on plain `fetch` for everything except Groq rather than
// on each vendor's SDK — this environment can't run `npm install`, and a
// REST call is all any of them actually need.
//
// Keys, every one of them free-tier, get one from:
//   GROQ_API_KEY         https://console.groq.com/keys
//   GEMINI_API_KEY       https://aistudio.google.com/apikey
//   CEREBRAS_API_KEY     https://cloud.cerebras.ai
//   CF_ACCOUNT_ID + CF_AI_API_TOKEN   https://dash.cloudflare.com (Workers AI)
//   OPENROUTER_API_KEY   https://openrouter.ai/keys  (use a ":free" model)
//   MISTRAL_API_KEY      https://console.mistral.ai/api-keys
//
// --- On surviving an outage, a rate limit, or an exhausted free tier ---
//
// Six providers is the shallow half of the answer. Three things do more:
//
//   1. **Retry before falling through.** A 429 or a 503 is usually over in
//      a second, and the old code treated both as "this provider is dead"
//      and moved on — burning the fallback chain on a blip, so that a
//      genuine outage later in the same request had nothing left to try.
//      Transient failures are now retried with backoff on the same
//      provider; only permanent ones (bad key, bad request, unknown model)
//      skip straight to the next.
//
//   2. **Never put an AI call on a user's critical path.** This is the one
//      that actually matters, and it is an architectural rule rather than
//      anything in this file. The assessment battery is the worked example:
//      its English, quantitative and personality sections come from fixed
//      banks in the repo, and only the role section is generated — once,
//      recruiter-side, before anything is sent. A provider being down
//      cannot touch a candidate sitting a test, because nothing they do
//      calls one. Where an AI call IS on a request path it either has a
//      non-AI fallback or returns a clearly-degraded result; it never
//      renders an error page.
//
//   3. **Make a total failure legible.** chatWithFallback throws with every
//      provider's error attached, because the failure this is most likely to
//      hide is the silent one: all six configured, five quietly 404ing on
//      renamed models, everything landing on the last one. That exact thing
//      happened once already — see the model-id note below.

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
//   Cerebras:   GET https://api.cerebras.ai/v1/models
const GROQ_MODEL = "openai/gpt-oss-120b";
const GEMINI_MODEL = "gemini-flash-latest"; // Google's own rolling alias for the current recommended Flash model — avoids re-pinning to a version number that gets deprecated later
const OPENROUTER_MODEL = "google/gemma-4-31b-it:free";
const MISTRAL_MODEL = "mistral-small-latest";
const CEREBRAS_MODEL = "llama-3.3-70b";
const CLOUDFLARE_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

let groqClient: Groq | null = null;
function getGroqClient(): Groq {
  if (!groqClient) groqClient = new Groq({ apiKey: process.env.GROQ_API_KEY });
  return groqClient;
}

export function isAiConfigured(): boolean {
  return PROVIDERS.some((p) => p.configured());
}

/**
 * HTTP status codes worth retrying on the SAME provider before falling
 * through to the next one.
 *
 * 429 is the important one. A rate limit means "not right now", not "not
 * ever", and treating it as a dead provider spends the whole fallback chain
 * on a condition that clears in a second — which is exactly how a brief
 * spike turns into a hard failure. 408/409 and the 5xx range are the same
 * story from the other direction.
 *
 * Everything else — 400, 401, 403, 404, 422 — is permanent for this
 * request. A bad key or a renamed model will not fix itself, and retrying it
 * three times just delays the fallback by a second and a half.
 */
const RETRYABLE_STATUSES = new Set([408, 409, 425, 429, 500, 502, 503, 504, 529]);

const MAX_ATTEMPTS_PER_PROVIDER = 3;
const BACKOFF_BASE_MS = 400;

class ProviderHttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "ProviderHttpError";
  }
}

function isRetryable(err: unknown): boolean {
  if (err instanceof ProviderHttpError) return RETRYABLE_STATUSES.has(err.status);

  // Groq comes through its SDK, which puts the code on `status`, and a
  // network-level failure (DNS, reset connection, timeout) has no status at
  // all — those are transient by definition and worth one more try.
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === "number") return RETRYABLE_STATUSES.has(status);
  return err instanceof TypeError || (err instanceof Error && /fetch|network|timeout|ECONN/i.test(err.message));
}

function retryAfterMs(err: unknown, attempt: number): number {
  // Honour the provider's own Retry-After when it sent one — guessing
  // shorter than a provider's stated window just earns another 429.
  const headerValue = (err as { retryAfterSeconds?: unknown } | null)?.retryAfterSeconds;
  if (typeof headerValue === "number" && headerValue > 0) {
    return Math.min(headerValue * 1000, 5_000);
  }
  // Exponential with jitter. Jitter matters because Vercel runs several
  // instances concurrently: without it, every instance that hit the same
  // rate limit retries in lockstep and trips it again.
  const base = BACKOFF_BASE_MS * 2 ** attempt;
  return Math.min(base + Math.random() * BACKOFF_BASE_MS, 4_000);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
  if (!res.ok) throw new ProviderHttpError(res.status, `Gemini error ${res.status}`);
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
  if (!res.ok) {
    const err = new ProviderHttpError(res.status, `${url} error ${res.status}`);
    const retryAfter = Number(res.headers.get("retry-after"));
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      (err as ProviderHttpError & { retryAfterSeconds?: number }).retryAfterSeconds = retryAfter;
    }
    throw err;
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || "";
}

const PROVIDERS: Provider[] = [
  { name: "groq", configured: () => Boolean(process.env.GROQ_API_KEY), chat: callGroq },
  { name: "gemini", configured: () => Boolean(process.env.GEMINI_API_KEY), chat: callGemini },
  {
    // Free tier is roughly a million tokens a day and it is by far the
    // fastest of the six, which makes it a good second line rather than a
    // last resort.
    name: "cerebras",
    configured: () => Boolean(process.env.CEREBRAS_API_KEY),
    chat: (messages, jsonMode) =>
      callOpenAiCompatible(
        "https://api.cerebras.ai/v1/chat/completions",
        process.env.CEREBRAS_API_KEY!,
        CEREBRAS_MODEL,
        messages,
        jsonMode
      ),
  },
  {
    // Workers AI. Needs an account id in the URL as well as a token, so it
    // is the one provider whose `configured` checks two env vars — without
    // both, the URL it would build is a 404 rather than an auth error, which
    // is a confusing way to discover a missing variable.
    name: "cloudflare",
    configured: () => Boolean(process.env.CF_ACCOUNT_ID && process.env.CF_AI_API_TOKEN),
    chat: (messages, jsonMode) =>
      callOpenAiCompatible(
        `https://api.cloudflare.com/client/v4/accounts/${process.env.CF_ACCOUNT_ID}/ai/v1/chat/completions`,
        process.env.CF_AI_API_TOKEN!,
        CLOUDFLARE_MODEL,
        messages,
        jsonMode
      ),
  },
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

/**
 * Provider order, overridable by `AI_PROVIDER_ORDER` as a comma-separated
 * list of names.
 *
 * Exists so a provider can be demoted or taken out of rotation from the
 * Vercel dashboard, without a deploy. When one provider starts failing in a
 * way the retry logic can't see — degraded quality, truncated JSON, a model
 * silently swapped underneath an alias — the useful response is to move it
 * down the list within the minute, not to ship a commit.
 *
 * Unknown names are ignored, and any configured provider the list omits is
 * appended at the end rather than dropped. Both of those are deliberate: a
 * typo in an env var must not silently disable the fallback chain.
 */
function orderedProviders(): Provider[] {
  const configured = PROVIDERS.filter((p) => p.configured());
  const raw = (process.env.AI_PROVIDER_ORDER ?? "").trim();
  if (!raw) return configured;

  const wanted = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const ranked = wanted
    .map((name) => configured.find((p) => p.name === name))
    .filter((p): p is Provider => Boolean(p));

  const rest = configured.filter((p) => !ranked.includes(p));
  return [...ranked, ...rest];
}

async function chatWithFallback(messages: ChatMessage[], jsonMode: boolean): Promise<string> {
  const available = orderedProviders();
  if (available.length === 0) {
    throw new Error("No AI provider is configured — set at least GROQ_API_KEY.");
  }

  // Collected rather than overwritten. When every provider fails, the one
  // thing worth knowing is WHY each one did — "all six failed" with only the
  // last error attached is how five silently-404ing providers stayed
  // invisible for weeks the last time this broke.
  const failures: string[] = [];

  for (const provider of available) {
    for (let attempt = 0; attempt < MAX_ATTEMPTS_PER_PROVIDER; attempt++) {
      try {
        const result = await provider.chat(messages, jsonMode);
        if (result) return result;
        // A 200 with an empty body. Not retryable on this provider — it
        // means the model returned nothing, usually a content filter, and
        // asking again gets the same nothing.
        failures.push(`${provider.name}: empty response`);
        break;
      } catch (err) {
        const retryable = isRetryable(err);
        const last = attempt === MAX_ATTEMPTS_PER_PROVIDER - 1;

        if (retryable && !last) {
          const wait = retryAfterMs(err, attempt);
          console.warn(
            `AI provider "${provider.name}" failed transiently (attempt ${attempt + 1}), retrying in ${wait}ms:`,
            err
          );
          await sleep(wait);
          continue;
        }

        failures.push(`${provider.name}: ${err instanceof Error ? err.message : String(err)}`);
        console.error(
          `AI provider "${provider.name}" failed${retryable ? " after retries" : " permanently"}, trying next:`,
          err
        );
        break;
      }
    }
  }

  throw new Error(
    `All ${available.length} configured AI providers failed — ${failures.join("; ")}`
  );
}

/** Plain-text chat completion (e.g. the AI Coach). Tries each configured provider in order until one succeeds. */
export async function generateChatReply(messages: ChatMessage[]): Promise<string> {
  return chatWithFallback(messages, false);
}

/**
 * JSON-mode chat completion (e.g. the Resume Analyzer). The caller validates
 * the parsed shape.
 *
 * NOTE for callers: every provider here needs the literal word "json"
 * somewhere in the messages. Groq returns HTTP 400 without it, and because
 * several callers invoke this fire-and-forget, the only symptom is a feature
 * that silently never produces anything. That exact bug shipped once — see
 * the regression test on buildRubricPrompt in assessment-scoring.test.ts.
 */
export async function generateJson<T = unknown>(messages: ChatMessage[]): Promise<T> {
  const raw = await chatWithFallback(messages, true);
  return JSON.parse(stripJsonFences(raw) || "{}") as T;
}

/**
 * Unwraps a ```json fenced block.
 *
 * Every provider here supports a JSON response format and most of them
 * honour it, but not all of them do all of the time — the smaller models
 * behind OpenRouter's free tier and Workers AI fairly often return correct
 * JSON wrapped in a markdown fence anyway. Throwing a SyntaxError on an
 * otherwise perfect response is a self-inflicted failure, and one that only
 * shows up on the fallback providers, i.e. exactly when something else has
 * already gone wrong.
 */
export function stripJsonFences(raw: string): string {
  const text = (raw ?? "").trim();
  if (!text.startsWith("```")) return text;
  return text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}
