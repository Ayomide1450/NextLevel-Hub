import { prisma } from "@/lib/prisma";

// Same normalization as the opportunities-search country filter (src/app/app/opportunities/page.tsx)
// — real `country` data is crawled/AI-sourced free text, so a naive DISTINCT count would over-count
// whitespace/casing duplicates ("Nigeria" vs "Nigeria ") and non-country phrases ("Worldwide").
const NON_COUNTRY_PATTERN = /^(all countries|worldwide|world\s*wide|any\s*country|pan[-\s]?africa)/i;

export type HomepageStats = {
  totalOpportunities: number;
  countriesCovered: number;
  applicationsTracked: number;
  categoryCounts: Partial<Record<string, number>>;
};

export async function computeHomepageStats(): Promise<HomepageStats> {
  const activeFilter = {
    status: "PUBLISHED",
    OR: [{ deadline: null }, { deadline: { gte: new Date() } }],
  };

  // Sequential, not Promise.all: this used to fire 4 queries at once, which
  // on its own could saturate the whole Prisma connection pool for a single
  // request (see the homepage connection-pool-exhaustion incident). Cached
  // for CACHE_TTL.HOMEPAGE_STATS, so the extra round-trip latency here only
  // hits a cold cache, not every visitor.
  const categoryGroups = await prisma.opportunity.groupBy({ by: ["category"], where: activeFilter, _count: true });
  // Total is just the sum of the per-category counts above — same
  // activeFilter, so this avoids a separate opportunity.count() query entirely.
  const total = categoryGroups.reduce((sum, g) => sum + g._count, 0);
  // Same activeFilter as the category/total counts above (PUBLISHED and not yet expired) — this used
  // to be PUBLISHED-only, which pulled in expired listings the other three homepage stats already
  // exclude, so "Countries Covered" quietly counted a bigger, inconsistent population than
  // "Opportunities Tracked" sat right next to on the page.
  const countryRows = await prisma.$queryRaw<{ country: string }[]>`
    SELECT DISTINCT country FROM "Opportunity"
    WHERE status = 'PUBLISHED' AND (deadline IS NULL OR deadline >= NOW())
      AND country IS NOT NULL AND TRIM(country) != ''
  `;
  const applicationsTracked = await prisma.application.count();

  const countrySet = new Set<string>();
  for (const { country } of countryRows) {
    const trimmed = country.trim();
    if (!trimmed || NON_COUNTRY_PATTERN.test(trimmed)) continue;
    countrySet.add(trimmed.toLowerCase());
  }

  return {
    totalOpportunities: total,
    countriesCovered: countrySet.size,
    applicationsTracked,
    categoryCounts: Object.fromEntries(categoryGroups.map((g) => [g.category, g._count])),
  };
}

/** Rounds down to a stable display value so the number doesn't need to change on every page load, with a "+" when the real count exceeds it. */
export function roundedCount(n: number): string {
  if (n < 20) return String(n);
  const magnitude = n >= 1000 ? 100 : 10;
  const rounded = Math.floor(n / magnitude) * magnitude;
  const display = rounded.toLocaleString();
  return rounded < n ? `${display}+` : display;
}
