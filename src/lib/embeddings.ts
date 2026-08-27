// Text embeddings via Gemini's free embedding API — genuinely free tier
// (1,500 requests/day, no credit card), and Gemini is already one of the
// configured providers in the AI fallback chain (lib/ai.ts), so this adds
// zero new services or accounts to manage. Output dimension is fixed at 768
// to match the `vector(768)` column in the schema — if you ever change this,
// the column size and every stored embedding need to change together.

const EMBED_MODEL = "gemini-embedding-001";
const OUTPUT_DIM = 768;

export function isEmbeddingConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

export type EmbeddingResult = { embedding: number[]; error?: undefined } | { embedding: null; error: string };

// 8s (the original budget) turned out to be too tight for Gemini's embedding
// endpoint in real production traffic — confirmed via repeated
// `TimeoutError: The operation was aborted due to timeout` entries in
// production logs, not a one-off. 15s gives real headroom while staying
// well under this app's various caller-side budgets (the crawl pipeline's
// own 45s TIME_BUDGET_MS, Vercel's Hobby 60s ceiling).
const TIMEOUT_MS = 15_000;

async function callGeminiEmbed(apiKey: string, text: string): Promise<EmbeddingResult> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:embedContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: `models/${EMBED_MODEL}`,
        content: { parts: [{ text: text.slice(0, 8000) }] }, // keep well under any input limit
        outputDimensionality: OUTPUT_DIM,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }
  );
  if (!res.ok) {
    const body = await res.text();
    console.error("Gemini embedding error:", body);
    return { embedding: null, error: `Gemini API returned HTTP ${res.status}: ${body.slice(0, 500)}` };
  }
  const data = await res.json();
  const values = data?.embedding?.values;
  if (!Array.isArray(values)) return { embedding: null, error: "Gemini response had no embedding values." };
  return { embedding: values };
}

function isRetryable(err: unknown): boolean {
  // Timeouts and plain network blips are worth one retry — a bad key, quota
  // exhaustion, or a malformed request (all surfaced as a non-2xx response,
  // not a thrown error) would just fail identically twice, so those don't
  // retry — see callGeminiEmbed's non-throwing HTTP-error branch above.
  if (!(err instanceof Error)) return false;
  return err.name === "TimeoutError" || err.name === "AbortError" || err.name === "TypeError";
}

/**
 * Returns a 768-dim embedding vector for the given text, or `embedding: null`
 * with a real `error` string if unconfigured/failed. Never throws — callers
 * should treat a null embedding as "skip this, don't block on it," but
 * should still surface `error` in any alert they raise, rather than a
 * generic "returned null" message with no detail. That gap is what made a
 * plain network timeout to Gemini get mis-triaged as a key/permissions
 * problem in production — see handoff.md.
 *
 * Retries once on a timeout/network error (not on a non-2xx response, which
 * would just fail the same way again) — same "one retry before giving up"
 * pattern src/lib/redis.ts already uses for its own transient failures.
 */
export async function generateEmbedding(text: string): Promise<EmbeddingResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { embedding: null, error: "GEMINI_API_KEY is not set." };
  if (!text.trim()) return { embedding: null, error: "No text to embed." };

  try {
    return await callGeminiEmbed(apiKey, text);
  } catch (err) {
    if (isRetryable(err)) {
      try {
        return await callGeminiEmbed(apiKey, text);
      } catch (retryErr) {
        console.error("Embedding generation failed (after retry):", retryErr);
        const message = retryErr instanceof Error ? `${retryErr.name}: ${retryErr.message} (after 1 retry)` : `${String(retryErr)} (after 1 retry)`;
        return { embedding: null, error: message };
      }
    }
    console.error("Embedding generation failed:", err);
    const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return { embedding: null, error: message };
  }
}

/** Builds the text an opportunity gets embedded from — title/org carry more search weight than the long description, so they're repeated. */
export function buildOpportunityEmbeddingText(o: { title: string; organization: string; description: string; eligibility?: string | null; category: string }): string {
  return [o.title, o.title, o.organization, o.category, o.description, o.eligibility].filter(Boolean).join("\n");
}
