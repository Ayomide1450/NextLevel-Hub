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

  const [total, categoryGroups, countryRows, applicationsTracked] = await Promise.all([
    prisma.opportunity.count({ where: activeFilter }),
    prisma.opportunity.groupBy({ by: ["category"], where: activeFilter, _count: true }),
    prisma.$queryRaw<{ country: string }[]>`
      SELECT DISTINCT country FROM "Opportunity"
      WHERE status = 'PUBLISHED' AND country IS NOT NULL AND TRIM(country) != ''
    `,
    prisma.application.count(),
  ]);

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
