import { prisma } from "@/lib/prisma";
import { getOrSetCache, CACHE_KEYS, CACHE_TTL } from "@/lib/cache";
import { closesLabel } from "@/lib/deadline-status";
import { categoryLabels } from "@/lib/opportunity-category-labels";
import { markdownResponse } from "@/lib/markdown-response";

// Markdown representation of /opportunities — same cached query
// src/app/opportunities/page.tsx uses (trending, 12 most recent open
// listings), rendered as a flat list instead of cards.
export async function GET() {
  const opportunitiesRaw = await getOrSetCache(CACHE_KEYS.TRENDING_OPPORTUNITIES, CACHE_TTL.TRENDING_OPPORTUNITIES, () =>
    prisma.opportunity.findMany({
      where: { status: "PUBLISHED", OR: [{ deadline: null }, { deadline: { gte: new Date() } }] },
      orderBy: { createdAt: "desc" },
      take: 12,
    })
  );
  const opportunities = opportunitiesRaw.map((o) => ({ ...o, deadline: o.deadline ? new Date(o.deadline) : null }));

  const lines = [
    `# ${opportunities.length}+ open right now.`,
    "",
    "Create a free account to apply, save opportunities, and get AI-matched recommendations.",
    "",
    "## Listings",
    "",
    ...(opportunities.length > 0
      ? opportunities.map((o) =>
          [
            `### [${o.title}](/opportunities/${o.id})`,
            `${o.organization} · ${categoryLabels[o.category as keyof typeof categoryLabels] ?? o.category}${o.destinationCountry ? ` · ${o.destinationCountry}` : ""}${o.remote ? " · Remote" : ""}`,
            `Closes: ${closesLabel(o.deadline)}`,
          ].join("\n")
        )
      : ["No opportunities published yet."]),
    "",
    "## Key pages",
    "",
    "- [Home](/)",
    "- [About](/about)",
    "- [Sitemap](/sitemap.xml)",
  ];

  return markdownResponse(lines.join("\n\n") + "\n");
}
