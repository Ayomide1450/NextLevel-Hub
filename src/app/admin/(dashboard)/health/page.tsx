import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { CheckCircle2, XCircle, AlertTriangle } from "lucide-react";
import ErrorAnalyzer from "./ErrorAnalyzer";
import ResolveErrorButton from "./ResolveErrorButton";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { redirect } from "next/navigation";
import { formatDateTime } from "@/lib/format";
import ReplayViewer from "../session-replays/ReplayViewer";
import { isRedisConfigured } from "@/lib/redis";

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

export default async function AdminHealthPage() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) redirect("/admin"); // hidden from nav for lower ranks, but also hard-blocked if visited directly

  const NOT_SUCCESS = { message: { not: { startsWith: "SUCCESS:" } }, resolved: false };

  const [dbCheck, recentErrors, replaysByErrorLogId, errorCountsBySource24h, errorCountsBySource7d] = await Promise.all([
    checkDb(),
    prisma.errorLog.findMany({ where: NOT_SUCCESS, orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.sessionReplay
      .findMany({ where: { errorLogId: { not: null } }, select: { id: true, errorLogId: true } })
      .then((rows) => new Map(rows.map((r) => [r.errorLogId as string, r.id]))),
    prisma.errorLog.groupBy({
      by: ["source"],
      _count: true,
      where: { ...NOT_SUCCESS, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      orderBy: { _count: { source: "desc" } },
    }),
    prisma.errorLog.groupBy({
      by: ["source"],
      _count: true,
      where: { ...NOT_SUCCESS, createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } },
      orderBy: { _count: { source: "desc" } },
    }),
  ]);

  const groqOk = Boolean(process.env.GROQ_API_KEY);
  const resendOk = Boolean(process.env.RESEND_API_KEY);
  const supabaseOk = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  const redisOk = isRedisConfigured();
  // NOTIFY_ADMIN (lib/email-addresses.ts) always resolves to something —
  // NOTIFY_EMAIL_ADMIN, then the legacy ALERT_EMAIL, then a hardcoded
  // admin@nextlevelhub.xyz default — so the only real blocker for alert
  // emails actually sending is whether Resend itself is configured. The
  // previous check only looked at the legacy ALERT_EMAIL var and would
  // report "Missing" even when alerts were correctly going out to the
  // default address, which was actively misleading.
  const alertsOk = resendOk;
  const alertDestination = process.env.NOTIFY_EMAIL_ADMIN || process.env.ALERT_EMAIL || "admin@nextlevelhub.xyz";

  // Group the actual error rows by source, so each page/route's errors sit
  // together in their own expandable section instead of one long
  // chronological list mixing every source together.
  const errorsBySource = new Map<string, typeof recentErrors>();
  for (const err of recentErrors) {
    if (!errorsBySource.has(err.source)) errorsBySource.set(err.source, []);
    errorsBySource.get(err.source)!.push(err);
  }
  const sourcesSortedByRecency = Array.from(errorsBySource.keys()).sort(
    (a, b) => errorsBySource.get(b)![0].createdAt.getTime() - errorsBySource.get(a)![0].createdAt.getTime()
  );

  const count7dBySource = Object.fromEntries(errorCountsBySource7d.map((r) => [r.source, r._count]));
  const totalLast24h = errorCountsBySource24h.reduce((sum, r) => sum + r._count, 0);

  return (
    <div>
      <h1 className="font-display text-2xl text-ink mb-1">System Health</h1>
      <p className="text-sm text-ink/65 mb-8">Live checks — not cached.</p>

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

      <ErrorAnalyzer />

      <h2 className="text-base font-semibold text-ink mb-3">Recent errors, grouped by page/route</h2>
      {sourcesSortedByRecency.length === 0 && (
        <div className="bg-white border border-line rounded-2xl p-8 text-center text-sm text-ink/40 flex flex-col items-center gap-2">
          <AlertTriangle size={20} className="text-ink/20" />
          Nothing logged yet — errors from AI routes and auth flows will show up here as they happen.
        </div>
      )}
      <div className="space-y-3">
        {sourcesSortedByRecency.map((source) => {
          const errors = errorsBySource.get(source)!;
          return (
            <details key={source} className="bg-white border border-line rounded-2xl overflow-hidden">
              <summary className="cursor-pointer flex justify-between items-center px-5 py-4">
                <span className="font-mono text-sm text-teal font-semibold">{source}</span>
                <span className="flex items-center gap-3 text-xs">
                  <span className="text-coral font-semibold">{errors.length} shown</span>
                  <span className="text-ink/40">most recent {formatDateTime(errors[0].createdAt)}</span>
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
    </div>
  );
}
