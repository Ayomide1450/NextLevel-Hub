import ClientRedirect from "@/components/ClientRedirect";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { prisma } from "@/lib/prisma";
import CrawlUrlForm from "./CrawlUrlForm";

const OUTCOME_STYLE: Record<string, string> = {
  NEW: "bg-teal/10 text-teal",
  UPDATED: "bg-gold/10 text-gold-deep",
  DUPLICATE: "bg-muted text-ink/50",
  EXPIRED: "bg-ink/5 text-ink/40",
  FAILED: "bg-coral/10 text-coral",
  NO_CONTENT: "bg-muted text-ink/40",
};

function outcomeLabel(outcome: string | null) {
  if (!outcome) return "Queued";
  return { NEW: "New", UPDATED: "Updated", DUPLICATE: "Duplicate", EXPIRED: "Expired", FAILED: "Failed", NO_CONTENT: "No content" }[outcome] || outcome;
}

export default async function CrawlerMonitoringPage() {
  // Same rank as source management (MANAGER+) — this screen exposes what
  // the crawler is doing across every configured source, not just one
  // opportunity's edit history.
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return <ClientRedirect to="/admin" />;

  const [sources, runs, recentResults] = await Promise.all([
    prisma.opportunitySource.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.crawlRun.findMany({ orderBy: { startedAt: "desc" }, take: 20 }),
    prisma.rawCrawlResult.findMany({
      where: { processed: true },
      orderBy: { crawledAt: "desc" },
      take: 30,
      select: { id: true, sourceName: true, sourceUrl: true, outcome: true, crawledAt: true, matchedOpportunityId: true },
    }),
  ]);

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h2 className="font-display text-2xl text-ink font-semibold mb-1">Crawler monitoring</h2>
        <p className="text-sm text-ink/65">
          History of every crawl run so far. The old nightly scheduled crawl was removed (GitHub Actions minutes
          kept running out, silently) — <strong>&quot;Crawl a URL now&quot; below is the only way anything gets
          crawled today.</strong> Configured sources at <a href="/admin/opportunity-sources" className="text-teal font-semibold">/admin/opportunity-sources</a> are
          kept for reference but nothing auto-crawls them anymore.
        </p>
      </div>

      <CrawlUrlForm />

      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-line">
          <h3 className="text-sm font-semibold text-ink">Configured sources (not auto-crawled)</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">URL</th>
                <th className="px-5 py-3">Last crawled</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((s) => (
                <tr key={s.id} className="border-t border-line">
                  <td className="px-5 py-3 font-medium text-ink">{s.name}</td>
                  <td className="px-5 py-3 text-ink/65 text-xs">{s.url}</td>
                  <td className="px-5 py-3 text-ink/65 text-xs">{s.lastCrawledAt ? s.lastCrawledAt.toLocaleString() : "Never"}</td>
                </tr>
              ))}
              {sources.length === 0 && (
                <tr><td colSpan={3} className="px-5 py-8 text-center text-ink/50 text-sm">No sources configured.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-line">
          <h3 className="text-sm font-semibold text-ink">Recent crawl runs</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
                <th className="px-5 py-3">Phase</th>
                <th className="px-5 py-3">Trigger</th>
                <th className="px-5 py-3">Started</th>
                <th className="px-5 py-3">Results</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="px-5 py-3 font-medium text-ink">{r.phase}</td>
                  <td className="px-5 py-3 text-ink/65 text-xs">{r.trigger}</td>
                  <td className="px-5 py-3 text-ink/65 text-xs">{r.startedAt.toLocaleString()}</td>
                  <td className="px-5 py-3 text-ink/65 text-xs">
                    {r.phase === "FETCH"
                      ? `${r.sourcesSucceeded} crawled, ${r.sourcesFailed} failed (of ${r.sourcesAttempted})`
                      : `${r.itemsNew} new, ${r.itemsUpdated} updated, ${r.itemsDuplicate} duplicate, ${r.itemsExpired} expired, ${r.itemsFailed} failed${r.itemsNeedsReview ? `, ${r.itemsNeedsReview} needs review` : ""}`}
                  </td>
                </tr>
              ))}
              {runs.length === 0 && (
                <tr><td colSpan={4} className="px-5 py-8 text-center text-ink/50 text-sm">No crawl runs logged yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-line">
          <h3 className="text-sm font-semibold text-ink">Recent crawl results</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
                <th className="px-5 py-3">Source</th>
                <th className="px-5 py-3">Outcome</th>
                <th className="px-5 py-3">Crawled</th>
                <th className="px-5 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {recentResults.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="px-5 py-3 text-ink/80">{r.sourceName}</td>
                  <td className="px-5 py-3">
                    <span className={`font-mono text-[11px] font-semibold px-2 py-1 rounded-md ${OUTCOME_STYLE[r.outcome ?? ""] ?? "bg-muted text-ink/50"}`}>
                      {outcomeLabel(r.outcome)}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-ink/65 text-xs">{r.crawledAt.toLocaleString()}</td>
                  <td className="px-5 py-3 text-right">
                    {r.matchedOpportunityId && (
                      <a href={`/admin/opportunities/${r.matchedOpportunityId}/edit`} className="text-teal font-semibold text-xs">View opportunity</a>
                    )}
                  </td>
                </tr>
              ))}
              {recentResults.length === 0 && (
                <tr><td colSpan={4} className="px-5 py-8 text-center text-ink/50 text-sm">Nothing processed yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
