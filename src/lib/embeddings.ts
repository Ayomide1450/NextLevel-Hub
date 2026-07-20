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

/** Returns a 768-dim embedding vector for the given text, or null if unconfigured/failed. Never throws — callers should treat null as "skip this, don't block on it." */
export async function generateEmbedding(text: string): Promise<number[] | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !text.trim()) return null;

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
      console.error("Gemini embedding error:", await res.text());
      return null;
    }
    const data = await res.json();
    const values = data?.embedding?.values;
    return Array.isArray(values) ? values : null;
  } catch (err) {
    console.error("Embedding generation failed:", err);
    return null;
  }
}

/** Builds the text an opportunity gets embedded from — title/org carry more search weight than the long description, so they're repeated. */
export function buildOpportunityEmbeddingText(o: { title: string; organization: string; description: string; eligibility?: string | null; category: string }): string {
  return [o.title, o.title, o.organization, o.category, o.description, o.eligibility].filter(Boolean).join("\n");
}
