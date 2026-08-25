import { prisma } from "@/lib/prisma";
import { getOrSetCache, CACHE_KEYS, CACHE_TTL } from "@/lib/cache";
import { computeHomepageStats, roundedCount } from "@/lib/homepage-stats";
import { markdownResponse } from "@/lib/markdown-response";

// Markdown representation of `/` — reached via src/proxy.ts rewriting GET /
// here when the request's Accept header prefers text/markdown over
// text/html (see src/lib/accept-negotiation.ts). Mirrors the same two
// cached queries src/app/page.tsx uses, at the same TTLs, so an agent asking
// for markdown never sees data more or less fresh than a browser would.
export async function GET() {
  const [opportunitiesRaw, stats] = await Promise.all([
    getOrSetCache(
      CACHE_KEYS.FEATURED_OPPORTUNITIES,
      CACHE_TTL.FEATURED_OPPORTUNITIES,
      () =>
        prisma.opportunity.findMany({
          where: { status: "PUBLISHED", OR: [{ deadline: null }, { deadline: { gte: new Date() } }] },
          orderBy: { createdAt: "desc" },
          take: 4,
        })
    ),
    getOrSetCache(CACHE_KEYS.HOMEPAGE_STATS, CACHE_TTL.HOMEPAGE_STATS, computeHomepageStats),
  ]);

  const lines = [
    "# NextLevel Hub — Board your next opportunity.",
    "",
    "NextLevel Hub finds the scholarships, jobs, grants and fellowships that actually match you — then helps you prepare a winning application. Free to browse; an account is required to save opportunities, apply, or use AI tools (resume review, cover letter drafting, AI coach).",
    "",
    `**${roundedCount(stats.totalOpportunities)}+** opportunities tracked across **${stats.countriesCovered}** countries.`,
    "",
    "## Recently added",
    "",
    ...(opportunitiesRaw.length > 0
      ? opportunitiesRaw.map((o) => `- [${o.title}](/opportunities/${o.id}) — ${o.organization}`)
      : ["No opportunities published yet."]),
    "",
    "## Key pages",
    "",
    "- [Browse opportunities](/opportunities) — full, filterable listing of every currently open opportunity",
    "- [About](/about) — what this platform is and who runs it",
    "- [Sitemap](/sitemap.xml) — every public URL on this site",
    "- [llms.txt](/llms.txt) — notes for automated access",
  ];

  return markdownResponse(lines.join("\n") + "\n");
}
