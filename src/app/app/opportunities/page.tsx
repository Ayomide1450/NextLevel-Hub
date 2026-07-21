import Link from "next/link";
import { Suspense } from "react";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import OpportunityCard from "@/components/ui/OpportunityCard";
import LiveSearchInput from "@/components/ui/LiveSearchInput";
import SaveSearchButton from "@/components/ui/SaveSearchButton";
import { semanticSearchOpportunities } from "@/lib/vector-search";

function formatDate(d: Date | null) {
  if (!d) return "No deadline";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

const categoryLabels: Record<string, string> = {
  SCHOLARSHIP: "Scholarships",
  REMOTE_JOB: "Remote Jobs",
  JOB: "Jobs",
  INTERNSHIP: "Internships",
  GRANT: "Grants",
  FELLOWSHIP: "Fellowships",
  COMPETITION: "Competitions",
  CONFERENCE: "Conferences",
  FREE_TRAINING: "Free Online Training",
  PAID_TRAINING: "Paid Online Training",
  UNITED_NATIONS: "United Nations",
  LEADERSHIP_PROGRAM: "Leadership Programs",
};

export default async function OpportunitiesSearchPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; q?: string }>;
}) {
  const { category, q } = await searchParams;
  const session = await auth();

  // Semantic search runs first when there's a query — falls back to the
  // original keyword `contains` matching if pgvector search isn't
  // configured, errors, or genuinely finds nothing close enough. This means
  // search can never silently break even if the AI provider is down.
  const semanticIds = q ? (await semanticSearchOpportunities(q, 30).catch(() => [])).map((r) => r.id) : [];
  const useSemanticResults = semanticIds.length > 0;

  const [opportunitiesRaw, savedRows] = await Promise.all([
    prisma.opportunity.findMany({
      where: {
        status: "PUBLISHED",
        AND: [
          { OR: [{ deadline: null }, { deadline: { gte: new Date() } }] },
          ...(category ? [{ category: category as never }] : []),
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

  const opportunities = useSemanticResults
    ? semanticIds.map((id) => opportunitiesRaw.find((o) => o.id === id)).filter((o): o is NonNullable<typeof o> => Boolean(o))
    : opportunitiesRaw;

  const savedIds = new Set(savedRows.map((s) => s.opportunityId));

  return (
    <div className="grid md:grid-cols-[230px_1fr] gap-6">
      <aside>
        <div className="mb-5">
          <h5 className="font-mono text-[11px] uppercase tracking-wide text-ink/50 mb-2.5">Category</h5>
          <div className="flex flex-wrap md:flex-col gap-2 md:gap-1.5">
            <Link
              href="/app/opportunities"
              className={`inline-block md:block w-fit text-[13px] px-3.5 py-2 md:px-3 md:py-1.5 rounded-full transition-colors ${
                !category
                  ? "font-semibold text-ink bg-gold border-[1.5px] border-gold"
                  : "text-ink/60 bg-white border-[1.5px] border-line-2 hover:border-ink/30"
              }`}
            >
              All categories
            </Link>
            {Object.entries(categoryLabels).map(([value, label]) => (
              <Link
                key={value}
                href={`/app/opportunities?category=${value}`}
                className={`inline-block md:block w-fit text-[13px] px-3.5 py-2 md:px-3 md:py-1.5 rounded-full transition-colors ${
                  category === value
                    ? "font-semibold text-ink bg-gold border-[1.5px] border-gold"
                    : "text-ink/60 bg-white border-[1.5px] border-line-2 hover:border-ink/30"
                }`}
              >
                {label}
              </Link>
            ))}
          </div>
        </div>
      </aside>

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
        <div className="flex justify-between items-center mb-4">
          <span className="font-mono text-[13px] text-ink/60">
            {opportunities.length} opportunities {q ? `matching "${q}"` : "depart soon"}
          </span>
        </div>

        {opportunities.length === 0 ? (
          <div className="bg-muted rounded-2xl p-10 text-center text-ink/50 text-sm">
            No opportunities found{q ? ` for "${q}"` : ""}. Try a different {q ? "search term" : "category"}, or run{" "}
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
