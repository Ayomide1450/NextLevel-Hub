import Link from "next/link";
import { Suspense } from "react";
import { X } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import OpportunityCard from "@/components/ui/OpportunityCard";
import OpportunityFilters from "@/components/ui/OpportunityFilters";
import LiveSearchInput from "@/components/ui/LiveSearchInput";
import SaveSearchButton from "@/components/ui/SaveSearchButton";
import { semanticSearchOpportunities } from "@/lib/vector-search";
import { categoryLabels } from "@/lib/opportunity-category-labels";

function formatDate(d: Date | null) {
  if (!d) return "No deadline";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// Real `country` data is crawled/AI-sourced free text, not a clean enum —
// duplicates differing only by whitespace/casing ("Nigeria " vs "Nigeria",
// "ALL COUNTRIES" vs "All Countries") and non-country phrases ("Pan-Africa",
// "World Wide Students Can Apply") show up in it. Grouping by a trimmed,
// lowercased key collapses the former; a name pattern drops the latter —
// those listings just stay visible whenever no country filter is applied,
// which is correct since they were never tied to one place anyway.
const NON_COUNTRY_PATTERN = /^(all countries|worldwide|world\s*wide|any\s*country|pan[-\s]?africa)/i;

async function getCountryOptions(): Promise<{ label: string; variants: string[] }[]> {
  const rows = await prisma.$queryRaw<{ country: string }[]>`
    SELECT DISTINCT country FROM "Opportunity"
    WHERE status = 'PUBLISHED' AND country IS NOT NULL AND TRIM(country) != ''
  `;

  const groups = new Map<string, { label: string; variants: string[] }>();
  for (const { country } of rows) {
    const trimmed = country.trim();
    if (!trimmed || NON_COUNTRY_PATTERN.test(trimmed)) continue;
    const key = trimmed.toLowerCase();
    const existing = groups.get(key);
    if (existing) existing.variants.push(country);
    else groups.set(key, { label: trimmed, variants: [country] });
  }

  return Array.from(groups.values()).sort((a, b) => a.label.localeCompare(b.label));
}

export default async function OpportunitiesSearchPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; q?: string; country?: string; remote?: string; sort?: string }>;
}) {
  const { category, q, country, remote, sort } = await searchParams;
  const session = await auth();
  const isRemote = remote === "1";

  // Semantic search runs first when there's a query — falls back to the
  // original keyword `contains` matching if pgvector search isn't
  // configured, errors, or genuinely finds nothing close enough. This means
  // search can never silently break even if the AI provider is down.
  const semanticIds = q ? (await semanticSearchOpportunities(q, 30).catch(() => [])).map((r) => r.id) : [];
  const useSemanticResults = semanticIds.length > 0;

  const countryOptions = await getCountryOptions();
  // Country filter matches against every raw whitespace/casing variant that
  // groups under the selected canonical label — precise, unlike a `contains`
  // substring match, which could false-positive on a country whose name is a
  // substring of another (e.g. a hypothetical "Guinea" matching "Guinea-Bissau").
  const countryVariants = country ? countryOptions.find((c) => c.label === country)?.variants ?? [country] : null;

  const [opportunitiesRaw, savedRows] = await Promise.all([
    prisma.opportunity.findMany({
      where: {
        status: "PUBLISHED",
        AND: [
          { OR: [{ deadline: null }, { deadline: { gte: new Date() } }] },
          ...(category ? [{ category: category as never }] : []),
          ...(countryVariants ? [{ country: { in: countryVariants } }] : []),
          ...(isRemote ? [{ remote: true }] : []),
          ...(useSemanticResults
            ? [{ id: { in: semanticIds } }]
            : q
            ? [{
                OR: [
                  { title: { contains: q, mode: "insensitive" as const } },
                  { organization: { contains: q, mode: "insensitive" as const } },
                ],
              }]
            : []),
        ],
      },
      orderBy: useSemanticResults ? undefined : { createdAt: "desc" },
    }),
    session?.user?.id
      ? prisma.savedOpportunity.findMany({ where: { userId: session.user.id }, select: { opportunityId: true } })
      : Promise.resolve([]),
  ]);

  let opportunities = useSemanticResults
    ? semanticIds.map((id) => opportunitiesRaw.find((o) => o.id === id)).filter((o): o is NonNullable<typeof o> => Boolean(o))
    : opportunitiesRaw;

  // An explicit sort choice always wins over the default ordering — relevance
  // (semantic distance) when searching, createdAt desc otherwise.
  if (sort === "closing") {
    opportunities = [...opportunities].sort((a, b) => {
      if (!a.deadline && !b.deadline) return 0;
      if (!a.deadline) return 1;
      if (!b.deadline) return -1;
      return a.deadline.getTime() - b.deadline.getTime();
    });
  } else if (sort === "newest") {
    opportunities = [...opportunities].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  const savedIds = new Set(savedRows.map((s) => s.opportunityId));
  const countryLabels = countryOptions.map((c) => c.label);

  const activeFilters = [
    category ? { key: "category", label: categoryLabels[category] ?? category } : null,
    country ? { key: "country", label: country } : null,
    isRemote ? { key: "remote", label: "Remote" } : null,
    sort ? { key: "sort", label: sort === "closing" ? "Closing soon" : "Newest" } : null,
  ].filter((f): f is { key: string; label: string } => Boolean(f));

  function chipHrefWithout(key: string) {
    const params = new URLSearchParams({
      ...(q ? { q } : {}),
      ...(category && key !== "category" ? { category } : {}),
      ...(country && key !== "country" ? { country } : {}),
      ...(isRemote && key !== "remote" ? { remote: "1" } : {}),
      ...(sort && key !== "sort" ? { sort } : {}),
    });
    const qs = params.toString();
    return qs ? `/app/opportunities?${qs}` : "/app/opportunities";
  }

  return (
    <div className="grid md:grid-cols-[230px_1fr] gap-6">
      <OpportunityFilters categoryLabels={categoryLabels} countries={countryLabels} />

      <section>
        <div className="mb-3">
          <Suspense fallback={<div className="h-[46px]" />}>
            <LiveSearchInput />
          </Suspense>
        </div>
        {(q || category) && (
          <div className="mb-3">
            <SaveSearchButton
              query={q}
              category={category}
              label={[q ? `"${q}"` : null, category ? categoryLabels[category] : null].filter(Boolean).join(" in ") || "Search"}
            />
          </div>
        )}

        {activeFilters.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mb-4">
            {activeFilters.map((f) => (
              <Link
                key={f.key}
                href={chipHrefWithout(f.key)}
                className="flex items-center gap-1.5 bg-ink text-white text-[12px] font-semibold pl-3 pr-2 py-1.5 rounded-full hover:bg-ink-2 transition-colors"
              >
                {f.label}
                <X size={12} />
              </Link>
            ))}
            <Link href={q ? `/app/opportunities?q=${encodeURIComponent(q)}` : "/app/opportunities"} className="text-[12px] font-semibold text-ink/50 hover:text-ink underline">
              Clear all
            </Link>
          </div>
        )}

        <div className="flex justify-between items-center mb-4">
          <span className="font-mono text-[13px] text-ink/65">
            {opportunities.length} opportunit{opportunities.length === 1 ? "y" : "ies"} {q ? `matching "${q}"` : "depart soon"}
          </span>
        </div>

        {opportunities.length === 0 ? (
          <div className="bg-muted rounded-2xl p-10 text-center text-ink/50 text-sm">
            No opportunities found{q ? ` for "${q}"` : ""}. Try a different {q ? "search term" : "filter"}, or run{" "}
            <code className="font-mono bg-white px-1.5 py-0.5 rounded">npx prisma db seed</code> to load sample data.
          </div>
        ) : (
          opportunities.map((o) => (
            <OpportunityCard
              key={o.id}
              id={o.id}
              title={o.title}
              org={`${o.organization}${o.country ? ` · ${o.country}` : o.remote ? " · Remote" : ""}`}
              imageUrl={o.imageUrl}
              tags={[
                ...(o.funding ? [{ label: o.funding, tone: "gold" as const }] : []),
                { label: categoryLabels[o.category] ?? o.category, tone: "teal" as const },
              ]}
              closes={formatDate(o.deadline)}
              route={o.remote ? "ANY → RMT" : o.country ? o.country.slice(0, 3).toUpperCase() : "—"}
              savedDefault={savedIds.has(o.id)}
            />
          ))
        )}
      </section>
    </div>
  );
}
