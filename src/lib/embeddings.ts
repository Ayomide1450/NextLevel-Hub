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

/**
 * Returns a 768-dim embedding vector for the given text, or `embedding: null`
 * with a real `error` string if unconfigured/failed. Never throws — callers
 * should treat a null embedding as "skip this, don't block on it," but
 * should still surface `error` in any alert they raise, rather than a
 * generic "returned null" message with no detail. That gap is what made a
 * plain 8s network timeout to Gemini get mis-triaged as a key/permissions
 * problem in production — see handoff.md.
 */
export async function generateEmbedding(text: string): Promise<EmbeddingResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { embedding: null, error: "GEMINI_API_KEY is not set." };
  if (!text.trim()) return { embedding: null, error: "No text to embed." };

  try {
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
        signal: AbortSignal.timeout(8000),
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
  } catch (err) {
    console.error("Embedding generation failed:", err);
    const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return { embedding: null, error: message };
  }
}

/** Builds the text an opportunity gets embedded from — title/org carry more search weight than the long description, so they're repeated. */
export function buildOpportunityEmbeddingText(o: { title: string; organization: string; description: string; eligibility?: string | null; category: string }): string {
  return [o.title, o.title, o.organization, o.category, o.description, o.eligibility].filter(Boolean).join("\n");
}
