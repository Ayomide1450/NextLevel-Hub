import { prisma } from "@/lib/prisma";
import { generateEmbedding, buildOpportunityEmbeddingText } from "@/lib/embeddings";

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
export async function updateOpportunityEmbedding(opportunityId: string): Promise<void> {
  const opp = await prisma.opportunity.findUnique({
    where: { id: opportunityId },
    select: { title: true, organization: true, description: true, eligibility: true, category: true },
  });
  if (!opp) return;

  const embedding = await generateEmbedding(buildOpportunityEmbeddingText(opp));
  if (!embedding) return; // not configured, or the call failed — leave the existing embedding (if any) as-is rather than clearing it

  await prisma.$executeRaw`
    UPDATE "Opportunity" SET embedding = ${toVectorLiteral(embedding)}::vector WHERE id = ${opportunityId}
  `;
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
