import ClientRedirect from "@/components/ClientRedirect";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { prisma } from "@/lib/prisma";
import OpportunitySourcesClient from "./OpportunitySourcesClient";

export default async function AdminOpportunitySourcesPage() {
  // Source configuration gates at MANAGER+ (see route handlers) — re-check
  // here too so a STAFF admin never even sees the management screen.
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return <ClientRedirect to="/admin" />;

  const sources = await prisma.opportunitySource.findMany({ orderBy: { createdAt: "desc" } });

  return (
    <div className="max-w-3xl">
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Opportunity sources</h2>
      <p className="text-sm text-ink/65 mb-6">
        Sites the nightly crawler pulls from. Only the HTML acquisition method is implemented today —
        RSS/sitemap/API sources are configurable here for a later phase, not crawled yet.
      </p>
      <OpportunitySourcesClient
        initialSources={sources.map((s) => ({
          ...s,
          createdAt: s.createdAt.toISOString(),
          updatedAt: s.updatedAt.toISOString(),
          lastCrawledAt: s.lastCrawledAt ? s.lastCrawledAt.toISOString() : null,
        }))}
      />
    </div>
  );
}
