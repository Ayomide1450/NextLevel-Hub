import { prisma } from "@/lib/prisma";

// RSS 2.0 feed of the latest published opportunities. This is the concrete,
// code-addressable piece of "showing up as a Google Preferred Source" — the
// rest of that feature (registering in Publisher Center, users tapping
// "Follow" in Search/Discover) needs a real, valid, autodiscoverable feed to
// point at. See the <link rel="alternate" type="application/rss+xml"> tag
// added in layout.tsx's metadata.alternates.types — that's what lets Google
// (and any RSS reader) find this URL without being told it directly.
//
// Deliberately NOT a Next.js `sitemap.ts`-style special file: those only
// support the sitemap/robots conventions, not arbitrary feed XML, so this is
// a plain route handler instead, same pattern as the /md/* content-
// negotiation routes.

const APP_URL = process.env.NEXTAUTH_URL || "https://www.nextlevelhub.xyz";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Feed descriptions must be plain text, not this app's lightweight markdown
// dialect (simple-markdown.ts) — strip the common markers rather than
// rendering them, since RSS readers don't interpret markdown either.
function toPlainText(markdown: string, maxLength = 500): string {
  const plain = markdown
    .replace(/[#*_`>]/g, "")
    .replace(/\r?\n+/g, " ")
    .trim();
  return plain.length > maxLength ? `${plain.slice(0, maxLength).trimEnd()}…` : plain;
}

export async function GET() {
  const opportunities = await prisma.opportunity.findMany({
    where: { status: "PUBLISHED" },
    select: {
      id: true,
      title: true,
      organization: true,
      description: true,
      category: true,
      destinationCountry: true,
      remote: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: 100, // most-recent window — same rationale as sitemap's 5000 cap, just sized for a feed rather than a full index
  });

  const items = opportunities
    .map((o) => {
      const url = `${APP_URL}/opportunities/${o.id}`;
      const location = o.remote ? "Remote" : o.destinationCountry || "Location varies";
      return `    <item>
      <title>${escapeXml(o.title)} — ${escapeXml(o.organization)}</title>
      <link>${escapeXml(url)}</link>
      <guid isPermaLink="true">${escapeXml(url)}</guid>
      <pubDate>${o.createdAt.toUTCString()}</pubDate>
      <category>${escapeXml(o.category)}</category>
      <description>${escapeXml(`${toPlainText(o.description)} (${location})`)}</description>
    </item>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>NextLevel Hub — Latest Opportunities</title>
    <link>${APP_URL}</link>
    <atom:link href="${APP_URL}/feed.xml" rel="self" type="application/rss+xml" />
    <description>Newly posted scholarships, jobs, internships, grants, and fellowships on NextLevel Hub.</description>
    <language>en</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      // Feed content changes as new opportunities land, but doesn't need
      // per-request freshness — a short public cache is fine and keeps
      // repeated crawler hits cheap. Same reasoning as the static
      // sitemap/robots files, just short-lived instead of build-time-static
      // since this route queries the DB per-request.
      "Cache-Control": "public, max-age=0, s-maxage=1800, stale-while-revalidate=3600",
    },
  });
}
