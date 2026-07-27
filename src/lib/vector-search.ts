import { prisma } from "@/lib/prisma";
import { generateEmbedding, buildOpportunityEmbeddingText, isEmbeddingConfigured } from "@/lib/embeddings";
import { logError } from "@/lib/error-log";

// pgvector's Postgres array literal format: '[0.1,0.2,...]'
function toVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}

/**
 * Generates and stores the embedding for one opportunity. Call this after
 * create/update whenever title/description/eligibility change — fire and
 * forget from the caller's perspective (never blocks the actual save), it
 * just quietly falls behind by one write if it fails, not something worth
 * failing the whole request over.
 */
/**
 * Returns whether an embedding was actually generated and saved — callers
 * that report progress (the backfill route in particular) need this,
 * because "the call ran" and "it produced a usable embedding" are different
 * things: generateEmbedding() never throws, it just returns null on any
 * failure, so silently ignoring the return value here previously let a
 * batch of 25 total failures get reported back to the admin as "25
 * succeeded."
 */
export async function updateOpportunityEmbedding(opportunityId: string): Promise<boolean> {
  const opp = await prisma.opportunity.findUnique({
    where: { id: opportunityId },
    select: { title: true, organization: true, description: true, eligibility: true, category: true },
  });
  if (!opp) return false;

  const embedding = await generateEmbedding(buildOpportunityEmbeddingText(opp));
  if (!embedding) {
    // Only worth an alert if a key IS set and it still failed (rate limit,
    // API error, network blip) — GEMINI_API_KEY simply not being configured
    // yet is an expected, unremarkable state, not a failure.
    if (isEmbeddingConfigured()) {
      logError("embeddings:updateOpportunityEmbedding", new Error(`Embedding generation returned null for opportunity ${opportunityId} despite GEMINI_API_KEY being set`));
    }
    return false; // leave the existing embedding (if any) as-is rather than clearing it
  }

  await prisma.$executeRaw`
    UPDATE "Opportunity" SET embedding = ${toVectorLiteral(embedding)}::vector WHERE id = ${opportunityId}
  `;
  return true;
}

/**
 * Processes up to `limit` published opportunities with no embedding yet.
 * Shared by the manual admin endpoint and the daily synthetic-checks cron —
 * the cron call is what makes this self-healing instead of depending on an
 * admin remembering to click "backfill" after noticing search results look
 * thin, which is exactly how this went unnoticed before.
 */
export async function backfillMissingEmbeddings(limit = 25): Promise<{ processed: number; succeeded: number; failed: number }> {
  const missing = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Opportunity" WHERE status = 'PUBLISHED' AND embedding IS NULL LIMIT ${limit}
  `;

  let succeeded = 0;
  let failed = 0;
  for (const { id } of missing) {
    const ok = await updateOpportunityEmbedding(id);
    if (ok) succeeded++;
    else failed++;
    await new Promise((r) => setTimeout(r, 300)); // stay well under Gemini's free-tier rate limit
  }

  return { processed: missing.length, succeeded, failed };
}

export type SimilarOpportunity = { id: string; title: string; organization: string; category: string; distance: number };

/** Natural-language semantic search — embeds the query, finds the closest opportunities by cosine distance. */
export async function semanticSearchOpportunities(query: string, limit = 10): Promise<SimilarOpportunity[]> {
  const embedding = await generateEmbedding(query);
  if (!embedding) return [];

  return prisma.$queryRaw<SimilarOpportunity[]>`
    SELECT id, title, organization, category, embedding <=> ${toVectorLiteral(embedding)}::vector AS distance
    FROM "Opportunity"
    WHERE status = 'PUBLISHED' AND embedding IS NOT NULL
      AND (deadline IS NULL OR deadline >= NOW())
    ORDER BY distance ASC
    LIMIT ${limit}
  `;
}

/** "Similar opportunities" for a detail page — finds other listings close to this one's own embedding, excluding itself. */
export async function findSimilarOpportunities(opportunityId: string, limit = 4): Promise<SimilarOpportunity[]> {
  return prisma.$queryRaw<SimilarOpportunity[]>`
    SELECT o2.id, o2.title, o2.organization, o2.category, o2.embedding <=> o1.embedding AS distance
    FROM "Opportunity" o1, "Opportunity" o2
    WHERE o1.id = ${opportunityId}
      AND o2.id != ${opportunityId}
      AND o2.status = 'PUBLISHED' AND o2.embedding IS NOT NULL AND o1.embedding IS NOT NULL
      AND (o2.deadline IS NULL OR o2.deadline >= NOW())
    ORDER BY distance ASC
    LIMIT ${limit}
  `;
}
