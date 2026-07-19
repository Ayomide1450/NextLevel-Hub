import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { analyzeIssue } from "@/lib/ops-ai-analysis";

const DAY_MS = 24 * 60 * 60 * 1000;

export default async function OpsDashboardPage() {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) redirect("/admin");

  const since24h = new Date(Date.now() - DAY_MS);
  const since7d = new Date(Date.now() - 7 * DAY_MS);

  const [
    recentChecks,
    checks24h,
    checks7d,
    recentErrors,
    lockedAccountsCount,
    rateLimitEvents24h,
    recentAuditLog,
  ] = await Promise.all([
    prisma.syntheticCheckResult.findMany({ orderBy: { checkedAt: "desc" }, take: 20 }),
    prisma.syntheticCheckResult.findMany({ where: { checkedAt: { gte: since24h } } }),
    prisma.syntheticCheckResult.findMany({ where: { checkedAt: { gte: since7d } } }),
    prisma.errorLog.findMany({ where: { message: { not: { startsWith: "SUCCESS:" } } }, orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.user.count({ where: { lockedUntil: { gt: new Date() } } }),
    prisma.rateLimitEvent.count({ where: { createdAt: { gte: since24h } } }),
    prisma.adminAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
  ]);

  // Uptime % per target, over the last 7 days of recorded checks.
  const targets = [...new Set(checks7d.map((c) => c.target))];
  const uptimeByTarget = targets.map((target) => {
    const forTarget = checks7d.filter((c) => c.target === target);
    const successCount = forTarget.filter((c) => c.success).length;
    const uptimePct = forTarget.length > 0 ? Math.round((successCount / forTarget.length) * 1000) / 10 : null;
    const last24h = checks24h.filter((c) => c.target === target);
    const failing24h = last24h.some((c) => !c.success);
    return { target, uptimePct, totalChecks: forTarget.length, failing24h };
  });

  // AI analysis only for the most recent 3 errors — keeps this page fast and
  // avoids burning AI calls analyzing the same old errors on every load.
  const analyzedErrors = await Promise.all(
    recentErrors.slice(0, 3).map(async (e) => ({
      ...e,
      analysis: await analyzeIssue(`Error from source "${e.source}": ${e.message}${e.stack ? `\nStack: ${e.stack.slice(0, 500)}` : ""}`),
    }))
  );

  const anyFailing24h = uptimeByTarget.some((t) => t.failing24h);

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Operations Dashboard</h2>
      <p className="text-sm text-ink/60 mb-6">
        Synthetic checks run hourly (see <code className="font-mono bg-muted px-1 rounded">vercel.json</code>). AI analysis is generated on-demand for recent errors, not stored permanently.
      </p>

      <div className={`rounded-2xl p-5 mb-6 ${anyFailing24h ? "bg-coral/10 border border-coral/30" : "bg-teal/10 border border-teal/30"}`}>
        <div className="font-semibold text-sm text-ink">
          {anyFailing24h ? "⚠ One or more checks failing in the last 24h" : "✓ All monitored targets healthy in the last 24h"}
        </div>
      </div>

      <h3 className="text-sm font-semibold text-ink mb-3">Uptime (7 days)</h3>
      <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3 mb-8">
        {uptimeByTarget.length === 0 && (
          <div className="col-span-full bg-muted rounded-xl p-6 text-center text-sm text-ink/40">
            No check history yet — the first cron run will populate this.
          </div>
        )}
        {uptimeByTarget.map((t) => (
          <div key={t.target} className={`bg-white border rounded-xl p-4 ${t.failing24h ? "border-coral/40" : "border-line"}`}>
            <div className="text-xs font-mono text-ink/50 uppercase">{t.target}</div>
            <div className={`text-2xl font-semibold mt-1 ${t.uptimePct !== null && t.uptimePct < 99 ? "text-coral" : "text-ink"}`}>
              {t.uptimePct !== null ? `${t.uptimePct}%` : "—"}
            </div>
            <div className="text-[11px] text-ink/40 mt-0.5">{t.totalChecks} checks / 7d</div>
          </div>
        ))}
      </div>

      <h3 className="text-sm font-semibold text-ink mb-3">Recent errors + AI analysis</h3>
      {analyzedErrors.length === 0 && (
        <div className="bg-muted rounded-xl p-6 text-center text-sm text-ink/40 mb-8">No recent errors logged.</div>
      )}
      <div className="space-y-3 mb-8">
        {analyzedErrors.map((e) => (
          <div key={e.id} className="bg-white border border-line rounded-2xl p-5">
            <div className="flex justify-between items-start mb-2">
              <div>
                <span className="font-mono text-xs bg-muted px-2 py-1 rounded-md text-ink/60">{e.source}</span>
                <span className="text-xs text-ink/40 ml-2">{e.createdAt.toLocaleString()}</span>
              </div>
              {e.analysis && (
                <span className={`text-[11px] font-semibold px-2 py-1 rounded-md ${
                  e.analysis.priority === "Critical" || e.analysis.priority === "High" ? "bg-coral/10 text-coral" : "bg-gold/10 text-gold-deep"
                }`}>
                  {e.analysis.priority} priority
                </span>
              )}
            </div>
            <p className="text-sm text-ink mb-2">{e.message}</p>
            {e.analysis ? (
              <div className="bg-muted rounded-lg p-3 text-xs text-ink/70 space-y-1">
                <p><strong>Root cause:</strong> {e.analysis.rootCause}</p>
                <p><strong>Recommended fix:</strong> {e.analysis.recommendedFix}</p>
                <p><strong>Affects users:</strong> {e.analysis.likelyAffectsUsers ? "Likely yes" : "Probably not"}</p>
              </div>
            ) : (
              <p className="text-xs text-ink/40 italic">AI analysis unavailable (no provider configured, or the call failed).</p>
            )}
          </div>
        ))}
      </div>

      <div className="grid sm:grid-cols-2 gap-4 mb-8">
        <div className="bg-white border border-line rounded-2xl p-5">
          <div className="font-mono text-[11px] uppercase text-ink/50">Locked accounts right now</div>
          <div className="text-2xl font-semibold text-ink mt-1">{lockedAccountsCount}</div>
        </div>
        <div className="bg-white border border-line rounded-2xl p-5">
          <div className="font-mono text-[11px] uppercase text-ink/50">Rate-limit hits (24h)</div>
          <div className="text-2xl font-semibold text-ink mt-1">{rateLimitEvents24h}</div>
        </div>
      </div>

      <h3 className="text-sm font-semibold text-ink mb-3">Recent admin actions</h3>
      <div className="bg-white border border-line rounded-2xl overflow-hidden mb-8">
        {recentAuditLog.length === 0 && <p className="p-5 text-sm text-ink/40 text-center">No actions logged yet.</p>}
        {recentAuditLog.map((a, i) => (
          <div key={a.id} className={`px-5 py-3 text-xs ${i !== recentAuditLog.length - 1 ? "border-b border-line" : ""}`}>
            <span className="font-semibold text-ink">{a.adminName}</span> — {a.action} — <span className="text-ink/40">{a.createdAt.toLocaleString()}</span>
          </div>
        ))}
      </div>

      <h3 className="text-sm font-semibold text-ink mb-3">Recent check runs</h3>
      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-muted text-left font-mono uppercase text-ink/50">
              <th className="px-4 py-2">Target</th>
              <th className="px-4 py-2">Result</th>
              <th className="px-4 py-2">Response</th>
              <th className="px-4 py-2">When</th>
            </tr>
          </thead>
          <tbody>
            {recentChecks.map((c) => (
              <tr key={c.id} className="border-t border-line">
                <td className="px-4 py-2">{c.target}</td>
                <td className={`px-4 py-2 font-semibold ${c.success ? "text-teal" : "text-coral"}`}>{c.success ? "OK" : c.errorMessage || "Failed"}</td>
                <td className="px-4 py-2">{c.responseMs}ms</td>
                <td className="px-4 py-2 text-ink/50">{c.checkedAt.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
