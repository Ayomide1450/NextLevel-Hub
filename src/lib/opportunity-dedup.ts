import { prisma } from "@/lib/prisma";
import { titleSimilarity, DUPLICATE_TITLE_SIMILARITY_THRESHOLD } from "@/lib/opportunity-import";

export type DedupMatch = { opportunityId: string; matchType: "URL" | "SIMILARITY"; score: number };

/**
 * Finds an existing (non-deleted) opportunity a freshly-crawled draft
 * should be treated as an update to, rather than a brand-new listing.
 * Two signals, tried in order:
 *
 * 1. URL match — the exact source page (or application URL) was already
 *    imported before. Cheap, exact, the common case (re-crawling the same
 *    source page on a schedule).
 * 2. Title/organization similarity — catches the same opportunity posted
 *    under a slightly reworded title (e.g. a source site editing its own
 *    page between crawls) where the URL itself changed or wasn't captured.
 *    Scoped to the same organization so an unrelated opportunity that
 *    happens to share generic wording ("Scholarship 2027") never matches.
 */
export async function findMatchingOpportunity(draft: {
  title: string;
  organization: string;
  sourceUrl: string;
  applyUrl: string | null;
}): Promise<DedupMatch | null> {
  const urlMatch = await prisma.opportunity.findFirst({
    where: {
      deletedAt: null,
      OR: [
        { sourceUrl: draft.sourceUrl },
        ...(draft.applyUrl ? [{ applyUrl: draft.applyUrl }] : []),
      ],
    },
    select: { id: true },
    orderBy: { createdAt: "desc" },
  });
  if (urlMatch) return { opportunityId: urlMatch.id, matchType: "URL", score: 1 };

  const sameOrgCandidates = await prisma.opportunity.findMany({
    where: { deletedAt: null, organization: { equals: draft.organization, mode: "insensitive" } },
    select: { id: true, title: true },
    take: 50, // bounded — an organization with 50+ listed opportunities already is an edge case, not worth an unbounded scan
  });

  let best: DedupMatch | null = null;
  for (const candidate of sameOrgCandidates) {
    const score = titleSimilarity(draft.title, candidate.title);
    if (score >= DUPLICATE_TITLE_SIMILARITY_THRESHOLD && (!best || score > best.score)) {
      best = { opportunityId: candidate.id, matchType: "SIMILARITY", score };
    }
  }
  return best;
}
