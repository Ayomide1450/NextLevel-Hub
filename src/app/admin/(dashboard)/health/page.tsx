import { prisma } from "@/lib/prisma";
import { CheckCircle2, XCircle, AlertTriangle } from "lucide-react";
import ErrorAnalyzer from "./ErrorAnalyzer";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { redirect } from "next/navigation";

async function checkDb() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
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

  const [dbOk, recentErrors, errorCountsBySource] = await Promise.all([
    checkDb(),
    prisma.errorLog.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.errorLog.groupBy({
      by: ["source"],
      _count: true,
      where: { createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      orderBy: { _count: { source: "desc" } },
    }),
  ]);

  const groqOk = Boolean(process.env.GROQ_API_KEY);
  const resendOk = Boolean(process.env.RESEND_API_KEY);
  const supabaseOk = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  const alertsOk = Boolean(process.env.ALERT_EMAIL && process.env.RESEND_API_KEY);

  return (
    <div>
      <h1 className="font-display text-2xl text-ink mb-1">System Health</h1>
      <p className="text-sm text-ink/60 mb-8">Live checks — not cached.</p>

      <div className="grid md:grid-cols-2 gap-5 mb-8">
        <div className="bg-white border border-line rounded-2xl p-6">
          <h2 className="text-sm font-semibold text-ink mb-1">Connections</h2>
          <StatusRow label="Database (Supabase Postgres)" ok={dbOk} detail={dbOk ? undefined : "Check if the Supabase project is paused"} />
          <StatusRow label="AI (Groq)" ok={groqOk} detail={groqOk ? undefined : "GROQ_API_KEY not set"} />
          <StatusRow label="Email (Resend)" ok={resendOk} detail={resendOk ? undefined : "RESEND_API_KEY not set"} />
          <StatusRow label="File storage (Supabase Storage)" ok={supabaseOk} detail={supabaseOk ? undefined : "Storage env vars not set"} />
          <StatusRow label="Email alerts" ok={alertsOk} detail={alertsOk ? undefined : "Set ALERT_EMAIL to get emailed when something breaks"} />
        </div>

        <div className="bg-white border border-line rounded-2xl p-6">
          <h2 className="text-sm font-semibold text-ink mb-3">Errors in the last 24h, by source</h2>
          {errorCountsBySource.length === 0 ? (
            <p className="text-sm text-ink/40 py-6 text-center">No errors logged in the last 24 hours.</p>
          ) : (
            errorCountsBySource.map((row) => (
              <div key={row.source} className="flex justify-between items-center py-2 text-sm">
                <span className="text-ink font-mono text-xs">{row.source}</span>
                <span className="text-coral font-semibold">{row._count}</span>
              </div>
            ))
          )}
        </div>
      </div>

      <ErrorAnalyzer />

      <h2 className="text-base font-semibold text-ink mb-3">Recent errors</h2>
      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        {recentErrors.length === 0 && (
          <div className="p-8 text-center text-sm text-ink/40 flex flex-col items-center gap-2">
            <AlertTriangle size={20} className="text-ink/20" />
            Nothing logged yet — errors from AI routes and auth flows will show up here as they happen.
          </div>
        )}
        {recentErrors.map((e, i) => (
          <details key={e.id} className={`px-5 py-4 ${i < recentErrors.length - 1 ? "border-b border-line" : ""}`}>
            <summary className="cursor-pointer flex justify-between items-center text-sm">
              <span className="font-mono text-xs text-teal">{e.source}</span>
              <span className="text-ink/40 text-xs">{new Date(e.createdAt).toLocaleString()}</span>
            </summary>
            <p className="text-sm text-ink mt-2">{e.message}</p>
            {e.stack && (
              <pre className="text-xs text-ink/50 bg-muted rounded-lg p-3 mt-2 overflow-x-auto whitespace-pre-wrap">
                {e.stack}
              </pre>
            )}
          </details>
        ))}
      </div>
    </div>
  );
}
