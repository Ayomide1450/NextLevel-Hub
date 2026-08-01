import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { CheckCircle2, XCircle, ChevronDown } from "lucide-react";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { analyzeIssue } from "@/lib/ops-ai-analysis";
import { formatDateTime } from "@/lib/format";
import { isRedisConfigured } from "@/lib/redis";
import ErrorAnalyzer from "./ErrorAnalyzer";
import ResolveErrorButton from "./ResolveErrorButton";
import ResolveAllButton from "./ResolveAllButton";
import ReplayViewer from "../session-replays/ReplayViewer";

// Thin per-check signal strip (last N checks, oldest→newest, left→right) —
// gives the same "is this actually flapping or was it one blip" read a
// sparkline would, without pulling in a charting library for six bars.
function SignalStrip({ checks }: { checks: { success: boolean }[] }) {
  if (checks.length === 0) return null;
  return (
    <div className="flex items-end gap-[3px] h-4 mt-2">
      {checks.map((c, i) => (
        <span
          key={i}
          className={`w-[3px] rounded-full ${c.success ? "h-4 bg-teal-light/70" : "h-4 bg-coral"}`}
        />
      ))}
    </div>
  );
}

function MetricTile({ label, value, accent }: { label: string; value: string; accent?: "coral" | "gold" }) {
  return (
    <div className="bg-white border border-line rounded-2xl px-5 py-4">
      <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink/45">{label}</div>
      <div className={`font-display text-[26px] font-semibold mt-1 leading-tight ${accent === "coral" ? "text-coral" : accent === "gold" ? "text-gold-deep" : "text-ink"}`}>
        {value}
      </div>
    </div>
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

type DbCheck = { ok: boolean; reachable: boolean; missingTables: string[] };

// A plain `SELECT 1` only proves the connection works — it can't catch a
// model that exists in schema.prisma (and in the deployed code) but whose
// table was never actually created in this database, since this project
// uses `prisma db push` with no migration files and nothing runs that
// automatically against production. That exact gap caused a real incident
// (AnnouncementRequest existed in code, not in the DB) that this check
// would have shown as "Configured" the whole time. Compare Prisma's own
// expected model list against what's actually in the database instead.
async function checkDb(): Promise<DbCheck> {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    return { ok: false, reachable: false, missingTables: [] };
  }

  try {
    const expectedTables = Prisma.dmmf.datamodel.models.map((m) => m.dbName || m.name);
    const rows = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
    `;
    const actualTables = new Set(rows.map((r) => r.table_name));
    const missingTables = expectedTables.filter((t) => !actualTables.has(t));
    return { ok: missingTables.length === 0, reachable: true, missingTables };
  } catch {
    // Connectivity is confirmed fine at this point — an introspection-query
    // failure here is a lesser concern than what this check used to cover,
    // so don't report the DB as down over it.
    return { ok: true, reachable: true, missingTables: [] };
  }
}

function StatusRow({ label, ok, detail }: { label: string; ok: boolean; detail?: string }) {
  return (
    <div className="flex items-center justify-between py-3 border-b border-line last:border-0">
      <div>
        <p className="text-sm font-medium text-ink">{label}</p>
        {detail && <p className="text-xs text-ink/40 mt-0.5">{detail}</p>}
      </div>
      {ok ? (
        <span className="flex items-center gap-1.5 text-teal text-xs font-semibold">
          <CheckCircle2 size={15} /> Configured
        </span>
      ) : (
        <span className="flex items-center gap-1.5 text-coral text-xs font-semibold">
          <XCircle size={15} /> Missing
        </span>
      )}
    </div>
  );
}

export default async function OpsDashboardPage() {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) redirect("/admin");

  const since24h = new Date(Date.now() - DAY_MS);
  const since7d = new Date(Date.now() - 7 * DAY_MS);
  const NOT_SUCCESS = { message: { not: { startsWith: "SUCCESS:" } }, resolved: false };

  const [
    dbCheck,
    recentChecks,
    checks24h,
    checks7d,
    recentErrorsForAnalysis,
    allUnresolvedErrors,
    replaysByErrorLogId,
    errorCountsBySource24h,
    errorCountsBySource7d,
    lockedAccountsCount,
    rateLimitEvents24h,
    recentAuditLog,
  ] = await Promise.all([
    checkDb(),
    prisma.syntheticCheckResult.findMany({ orderBy: { checkedAt: "desc" }, take: 20 }),
    prisma.syntheticCheckResult.findMany({ where: { checkedAt: { gte: since24h } } }),
    prisma.syntheticCheckResult.findMany({ where: { checkedAt: { gte: since7d } } }),
    prisma.errorLog.findMany({ where: { message: { not: { startsWith: "SUCCESS:" } } }, orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.errorLog.findMany({ where: NOT_SUCCESS, orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.sessionReplay
      .findMany({ where: { errorLogId: { not: null } }, select: { id: true, errorLogId: true } })
      .then((rows) => new Map(rows.map((r) => [r.errorLogId as string, r.id]))),
    prisma.errorLog.groupBy({
      by: ["source"],
      _count: true,
      where: { ...NOT_SUCCESS, createdAt: { gte: since24h } },
      orderBy: { _count: { source: "desc" } },
    }),
    prisma.errorLog.groupBy({
      by: ["source"],
      _count: true,
      where: { ...NOT_SUCCESS, createdAt: { gte: since7d } },
      orderBy: { _count: { source: "desc" } },
    }),
    prisma.user.count({ where: { lockedUntil: { gt: new Date() } } }),
    prisma.rateLimitEvent.count({ where: { createdAt: { gte: since24h } } }),
    prisma.adminAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
  ]);

  const groqOk = Boolean(process.env.GROQ_API_KEY);
  const resendOk = Boolean(process.env.RESEND_API_KEY);
  const supabaseOk = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  const redisOk = isRedisConfigured();
  // NOTIFY_ADMIN (lib/email-addresses.ts) always resolves to something —
  // NOTIFY_EMAIL_ADMIN, then the legacy ALERT_EMAIL, then a hardcoded
  // admin@nextlevelhub.xyz default — so the only real blocker for alert
  // emails actually sending is whether Resend itself is configured.
  const alertsOk = resendOk;
  const alertDestination = process.env.NOTIFY_EMAIL_ADMIN || process.env.ALERT_EMAIL || "admin@nextlevelhub.xyz";

  // Uptime % per target, over the last 7 days of recorded checks.
  const targets = [...new Set(checks7d.map((c) => c.target))];
  const uptimeByTarget = targets.map((target) => {
    const forTarget = checks7d.filter((c) => c.target === target);
    const successCount = forTarget.filter((c) => c.success).length;
    const uptimePct = forTarget.length > 0 ? Math.round((successCount / forTarget.length) * 1000) / 10 : null;
    const last24h = checks24h.filter((c) => c.target === target);
    const failing24h = last24h.some((c) => !c.success);
    const recentForTarget = forTarget
      .slice()
      .sort((a, b) => a.checkedAt.getTime() - b.checkedAt.getTime())
      .slice(-24);
    return { target, uptimePct, totalChecks: forTarget.length, failing24h, recentForTarget };
  });
  const uptimePcts = uptimeByTarget.map((t) => t.uptimePct).filter((p): p is number => p !== null);
  const avgUptime = uptimePcts.length > 0 ? Math.round((uptimePcts.reduce((a, b) => a + b, 0) / uptimePcts.length) * 10) / 10 : null;

  // AI analysis only for the most recent 5 errors — keeps this page fast and
  // avoids burning AI calls analyzing the same old errors on every load.
  const analyzedErrors = await Promise.all(
    recentErrorsForAnalysis.map(async (e) => ({
      ...e,
      analysis: await analyzeIssue(`Error from source "${e.source}": ${e.message}${e.stack ? `\nStack: ${e.stack.slice(0, 500)}` : ""}`),
    }))
  );

  // Group ALL unresolved error rows by source for the exhaustive, resolvable list below.
  const errorsBySource = new Map<string, typeof allUnresolvedErrors>();
  for (const err of allUnresolvedErrors) {
    if (!errorsBySource.has(err.source)) errorsBySource.set(err.source, []);
    errorsBySource.get(err.source)!.push(err);
  }
  const sourcesSortedByRecency = Array.from(errorsBySource.keys()).sort(
    (a, b) => errorsBySource.get(b)![0].createdAt.getTime() - errorsBySource.get(a)![0].createdAt.getTime()
  );
  const count7dBySource = Object.fromEntries(errorCountsBySource7d.map((r) => [r.source, r._count]));
  const totalLast24h = errorCountsBySource24h.reduce((sum, r) => sum + r._count, 0);
  const activeGroupsCount = sourcesSortedByRecency.filter(
    (source) => Date.now() - errorsBySource.get(source)![0].createdAt.getTime() <= DAY_MS
  ).length;

  const anyFailing24h = uptimeByTarget.some((t) => t.failing24h) || !dbCheck.ok;

  return (
    <div>
      <div className="flex items-center gap-2.5 mb-1">
        <span className="relative flex w-1.5 h-1.5">
          <span className={`absolute inline-flex h-full w-full rounded-full ${anyFailing24h ? "bg-coral" : "bg-gold"} opacity-75 animate-ping`} />
          <span className={`relative inline-flex w-1.5 h-1.5 rounded-full ${anyFailing24h ? "bg-coral" : "bg-gold"}`} />
        </span>
        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink/40">Live Operations</span>
      </div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Operations Dashboard</h2>
      <p className="text-sm text-ink/65 mb-6">
        Synthetic checks run automatically roughly every 10 minutes (a scheduled GitHub Action, since Vercel&rsquo;s
        plan caps native cron at twice a day) plus a daily housekeeping cron for backfills/cleanup. Every error also
        gets AI root-cause analysis the moment it&rsquo;s logged — the triage below is a live view, not a report you
        have to ask for.
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <MetricTile label="Avg 7d uptime" value={avgUptime !== null ? `${avgUptime}%` : "—"} accent={avgUptime !== null && avgUptime < 99 ? "coral" : undefined} />
        <MetricTile label="Errors (24h)" value={String(totalLast24h)} accent={totalLast24h > 0 ? "gold" : undefined} />
        <MetricTile label="Active issues" value={String(activeGroupsCount)} accent={activeGroupsCount > 0 ? "coral" : undefined} />
        <MetricTile label="Checks run (24h)" value={String(checks24h.length)} />
      </div>

      <div className="bg-ink rounded-[20px] p-6 text-white shadow-[0_30px_60px_-30px_rgba(18,32,59,0.55)] mb-8">
        <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-5">
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold">System Status</span>
          <span className={`flex items-center gap-2 font-mono text-[11px] font-semibold ${anyFailing24h ? "text-coral" : "text-teal-light"}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${anyFailing24h ? "bg-coral animate-pulse2" : "bg-teal-light"}`} />
            {anyFailing24h ? "Degraded — check failing targets below" : "All systems healthy"}
          </span>
        </div>

        <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-white/40 mb-3">7-Day Uptime</div>
        {uptimeByTarget.length === 0 ? (
          <p className="text-sm text-white/40 py-4">No check history yet — the first cron run will populate this.</p>
        ) : (
          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-4">
            {uptimeByTarget.map((t) => (
              <div key={t.target} className="border-b border-white/[0.07] pb-3 last:border-none">
                <div className="flex items-center gap-1.5 mb-1">
                  <span className={`w-[5px] h-[5px] rounded-full ${t.failing24h ? "bg-coral" : "bg-teal-light"}`} />
                  <span className="font-mono text-[10.5px] uppercase tracking-wide text-white/50">{t.target}</span>
                </div>
                <div className={`font-display text-[26px] font-semibold leading-tight ${t.uptimePct !== null && t.uptimePct < 99 ? "text-coral" : "text-white"}`}>
                  {t.uptimePct !== null ? `${t.uptimePct}%` : "—"}
                </div>
                <div className="text-[11px] text-white/35 mt-0.5">{t.totalChecks} checks recorded</div>
                <SignalStrip checks={t.recentForTarget} />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid md:grid-cols-2 gap-5 mb-8">
        <div className="bg-white border border-line rounded-2xl p-6">
          <h2 className="text-sm font-semibold text-ink mb-1">Connections</h2>
          <StatusRow
            label="Database (Supabase Postgres)"
            ok={dbCheck.ok}
            detail={
              !dbCheck.reachable
                ? "Check if the Supabase project is paused"
                : dbCheck.missingTables.length > 0
                  ? `Schema out of sync — missing table(s): ${dbCheck.missingTables.join(", ")}. Run npx prisma db push against this database.`
                  : undefined
            }
          />
          <StatusRow label="AI (Groq)" ok={groqOk} detail={groqOk ? undefined : "GROQ_API_KEY not set"} />
          <StatusRow label="Email (Resend)" ok={resendOk} detail={resendOk ? undefined : "RESEND_API_KEY not set"} />
          <StatusRow label="File storage (Supabase Storage)" ok={supabaseOk} detail={supabaseOk ? undefined : "Storage env vars not set"} />
          <StatusRow label="Cache (Upstash Redis)" ok={redisOk} detail={redisOk ? "Optional — degrades to a live DB read on failure" : "Not configured — every request falls back to a live DB read"} />
          <StatusRow label="Email alerts" ok={alertsOk} detail={alertsOk ? `Sent to ${alertDestination}` : "RESEND_API_KEY not set — alerts can't send regardless of destination address"} />
        </div>

        <div className="bg-white border border-line rounded-2xl p-6">
          <div className="flex justify-between items-baseline mb-3">
            <h2 className="text-sm font-semibold text-ink">Errors by page/route</h2>
            <span className="font-mono text-xs text-ink/40">{totalLast24h} in last 24h</span>
          </div>
          {errorCountsBySource24h.length === 0 ? (
            <p className="text-sm text-ink/40 py-6 text-center">No errors logged in the last 24 hours.</p>
          ) : (
            <div className="space-y-1">
              {errorCountsBySource24h.map((row) => (
                <div key={row.source} className="flex justify-between items-center py-2 text-sm border-b border-line last:border-0">
                  <span className="text-ink font-mono text-xs">{row.source}</span>
                  <span className="flex items-center gap-3">
                    <span className="text-coral font-semibold">{row._count} / 24h</span>
                    <span className="text-ink/30 text-xs">{count7dBySource[row.source] ?? 0} / 7d</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 mb-3">
        <span className="w-1 h-1 rounded-full bg-ink/30" />
        <h3 className="text-sm font-semibold text-ink">Most recent errors, AI-triaged</h3>
      </div>
      {analyzedErrors.length === 0 && (
        <div className="bg-muted rounded-xl p-6 text-center text-sm text-ink/40 mb-8">No recent errors logged.</div>
      )}
      <div className="space-y-3 mb-8">
        {analyzedErrors.map((e) => (
          <div key={e.id} className="bg-white border border-line rounded-2xl p-5 hover:border-line-2 transition-colors">
            <div className="flex justify-between items-start mb-2">
              <div>
                <span className="font-mono text-xs bg-muted px-2 py-1 rounded-md text-ink/65">{e.source}</span>
                <span className="text-xs text-ink/40 ml-2">{formatDateTime(e.createdAt)}</span>
              </div>
              {e.analysis && (
                <span className={`flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full ${
                  e.analysis.priority === "Critical" || e.analysis.priority === "High" ? "bg-coral/10 text-coral" : "bg-gold/10 text-gold-deep"
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${e.analysis.priority === "Critical" || e.analysis.priority === "High" ? "bg-coral" : "bg-gold"}`} />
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
          <div className="font-display text-[28px] font-semibold text-ink mt-1">{lockedAccountsCount}</div>
        </div>
        <div className="bg-white border border-line rounded-2xl p-5">
          <div className="font-mono text-[11px] uppercase text-ink/50">Rate-limit hits (24h)</div>
          <div className="font-display text-[28px] font-semibold text-ink mt-1">{rateLimitEvents24h}</div>
        </div>
      </div>

      <h2 className="text-base font-semibold text-ink mb-1">All unresolved errors, grouped by page/route</h2>
      <ErrorAnalyzer />
      {sourcesSortedByRecency.length === 0 && (
        <div className="bg-white border border-line rounded-2xl p-8 text-center text-sm text-ink/40 mb-8">
          Nothing unresolved — errors from AI routes and auth flows will show up here as they happen.
        </div>
      )}
      <div className="space-y-3 mb-8">
        {sourcesSortedByRecency.map((source) => {
          const errors = errorsBySource.get(source)!;
          // A source that hasn't recurred in a day reads as "still actively
          // broken" if it's styled identically to one that just happened —
          // that's the exact confusion a fixed-but-unresolved error causes.
          // Badge it as stale instead of alarming-red once it's gone quiet.
          const isStale = Date.now() - errors[0].createdAt.getTime() > 24 * 60 * 60 * 1000;
          return (
            <details key={source} className="group bg-white border border-line rounded-2xl overflow-hidden">
              <summary className="cursor-pointer flex justify-between items-center px-5 py-4 gap-3 [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2 min-w-0">
                  <ChevronDown size={15} className="text-ink/30 shrink-0 transition-transform group-open:rotate-180" />
                  <span className="font-mono text-sm text-teal font-semibold truncate">{source}</span>
                  {isStale && (
                    <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-ink/40 bg-muted px-2 py-0.5 rounded-full">
                      Quiet {formatDateTime(errors[0].createdAt)}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-3 text-xs shrink-0">
                  <span className={`font-semibold ${isStale ? "text-ink/40" : "text-coral"}`}>{errors.length} shown</span>
                  {!isStale && <span className="text-ink/40 hidden sm:inline">most recent {formatDateTime(errors[0].createdAt)}</span>}
                  <ResolveAllButton source={source} count={errors.length} />
                </span>
              </summary>
              <div className="border-t border-line">
                {errors.map((e, i) => (
                  <details key={e.id} className={`px-5 py-4 ${i < errors.length - 1 ? "border-b border-line" : ""}`}>
                    <summary className="cursor-pointer flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 text-sm">
                      <span className="text-ink break-words min-w-0">{e.message}</span>
                      <span className="flex items-center gap-3 shrink-0 sm:ml-3">
                        <span className="text-ink/40 text-xs">{formatDateTime(e.createdAt)}</span>
                        {replaysByErrorLogId.get(e.id) && <ReplayViewer id={replaysByErrorLogId.get(e.id)!} />}
                        <ResolveErrorButton id={e.id} />
                      </span>
                    </summary>
                    {e.stack && (
                      <pre className="text-xs text-ink/50 bg-muted rounded-lg p-3 mt-2 overflow-x-auto whitespace-pre-wrap break-all">
                        {e.stack}
                      </pre>
                    )}
                  </details>
                ))}
              </div>
            </details>
          );
        })}
      </div>

      <div className="flex items-center gap-2 mb-3">
        <span className="w-1 h-1 rounded-full bg-ink/30" />
        <h3 className="text-sm font-semibold text-ink">Recent admin actions</h3>
      </div>
      <div className="bg-white border border-line rounded-2xl overflow-hidden mb-8">
        {recentAuditLog.length === 0 && <p className="p-5 text-sm text-ink/40 text-center">No actions logged yet.</p>}
        {recentAuditLog.map((a, i) => (
          <div key={a.id} className={`px-5 py-3 text-xs ${i !== recentAuditLog.length - 1 ? "border-b border-line" : ""}`}>
            <span className="font-semibold text-ink">{a.adminName}</span> — {a.action} — <span className="text-ink/40">{formatDateTime(a.createdAt)}</span>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2 mb-3">
        <span className="w-1 h-1 rounded-full bg-ink/30" />
        <h3 className="text-sm font-semibold text-ink">Recent check runs</h3>
      </div>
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
                <td className="px-4 py-2 text-ink/50">{formatDateTime(c.checkedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
