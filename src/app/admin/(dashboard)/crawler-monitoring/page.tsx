import ClientRedirect from "@/components/ClientRedirect";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { prisma } from "@/lib/prisma";
import ProcessCrawlQueueButton from "@/app/admin/(dashboard)/ai-suggestions/ProcessCrawlQueueButton";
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

  const [sources, runs, recentResults, pendingCount] = await Promise.all([
    prisma.opportunitySource.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.crawlRun.findMany({ orderBy: { startedAt: "desc" }, take: 20 }),
    prisma.rawCrawlResult.findMany({
      where: { processed: true },
      orderBy: { crawledAt: "desc" },
      take: 30,
      select: { id: true, sourceName: true, sourceUrl: true, outcome: true, crawledAt: true, matchedOpportunityId: true },
    }),
    prisma.rawCrawlResult.count({ where: { processed: false } }),
  ]);

  const now = Date.now();

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h2 className="font-display text-2xl text-ink font-semibold mb-1">Crawler monitoring</h2>
        <p className="text-sm text-ink/65">
          Source status, crawl history, and the queue backlog across every configured opportunity source. Sources
          themselves are managed at <a href="/admin/opportunity-sources" className="text-teal font-semibold">/admin/opportunity-sources</a>.
        </p>
      </div>

      <CrawlUrlForm />

      <div className="grid sm:grid-cols-3 gap-4">
        <div className="bg-white border border-line rounded-2xl p-5">
          <div className="font-mono text-[11px] uppercase text-ink/50">Active sources</div>
          <div className="text-2xl font-semibold text-ink mt-1">{sources.filter((s) => s.isActive).length}</div>
        </div>
        <div className="bg-white border border-line rounded-2xl p-5">
          <div className="font-mono text-[11px] uppercase text-ink/50">Queue backlog</div>
          <div className="text-2xl font-semibold text-ink mt-1">{pendingCount}</div>
        </div>
        <div className="bg-white border border-line rounded-2xl p-5 flex flex-col justify-between">
          <div className="font-mono text-[11px] uppercase text-ink/50 mb-2">Process now</div>
          <ProcessCrawlQueueButton />
        </div>
      </div>

      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-line">
          <h3 className="text-sm font-semibold text-ink">Source status</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Last crawl</th>
                <th className="px-5 py-3">Next crawl</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((s) => {
                const nextCrawlAt = s.lastCrawledAt ? new Date(s.lastCrawledAt.getTime() + s.crawlFrequencyHours * 3600 * 1000) : null;
                const dueNow = !s.lastCrawledAt || (nextCrawlAt ? nextCrawlAt.getTime() <= now : false);
                return (
                  <tr key={s.id} className="border-t border-line">
                    <td className="px-5 py-3 font-medium text-ink">{s.name}</td>
                    <td className="px-5 py-3">
                      <span className={`font-mono text-[11px] font-semibold px-2 py-1 rounded-md ${s.isActive ? "bg-teal/10 text-teal" : "bg-muted text-ink/50"}`}>
                        {s.isActive ? "Active" : "Paused"}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-ink/65 text-xs">{s.lastCrawledAt ? s.lastCrawledAt.toLocaleString() : "Never"}</td>
                    <td className="px-5 py-3 text-xs">
                      {!s.isActive ? <span className="text-ink/40">—</span> : dueNow ? <span className="text-teal font-semibold">Due now</span> : <span className="text-ink/65">{nextCrawlAt?.toLocaleString()}</span>}
                    </td>
                  </tr>
                );
              })}
              {sources.length === 0 && (
                <tr><td colSpan={4} className="px-5 py-8 text-center text-ink/50 text-sm">No sources configured yet.</td></tr>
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
