import Link from "next/link";
import ClientRedirect from "@/components/ClientRedirect";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { formatDateTime } from "@/lib/format";
import { Download, AlertTriangle } from "lucide-react";
import ReplayViewer from "./ReplayViewer";

// MASTER-only — same sensitivity level session replays always had: this shows raw
// on-screen content from real user sessions (typed field VALUES are never
// captured, per SessionReplayRecorder's maskAllInputs, but everything else
// rendered on screen still is), so it's gated tighter than general oversight.
export default async function SessionReplaysPage() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return <ClientRedirect to="/admin" />;

  const [replays, rageClicks] = await Promise.all([
    prisma.sessionReplay.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.rageClickEvent.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
  ]);

  return (
    <div>
      <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
        <h2 className="font-display text-2xl text-ink font-semibold">Session replays &amp; rage clicks</h2>
        <Link
          href="/api/admin/session-replays/export"
          className="flex items-center gap-1.5 text-xs font-semibold text-ink/60 hover:text-ink border border-line-2 rounded-lg px-3 py-2"
        >
          <Download size={13} /> Export CSV
        </Link>
      </div>
      <p className="text-sm text-ink/65 mb-8">
        Only captured when something actually goes wrong — an unhandled error or a rage click — not every visit.
        Typed field values are never recorded. Auto-deleted after 30 days.
      </p>

      <h3 className="text-sm font-semibold text-ink mb-3">Recent replays</h3>
      {replays.length === 0 ? (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40 mb-8">Nothing captured yet.</div>
      ) : (
        <div className="bg-white border border-line rounded-2xl overflow-hidden mb-8">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
                  <th className="px-5 py-3">When</th>
                  <th className="px-5 py-3">Trigger</th>
                  <th className="px-5 py-3">Page</th>
                  <th className="px-5 py-3">User</th>
                  <th className="px-5 py-3">Duration</th>
                  <th className="px-5 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {replays.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    <td className="px-5 py-3 text-ink/50 font-mono text-xs whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                    <td className="px-5 py-3">
                      <span className={`flex items-center gap-1 text-xs font-semibold ${r.trigger === "ERROR" ? "text-coral" : "text-gold-deep"}`}>
                        {r.trigger === "ERROR" && <AlertTriangle size={12} />}
                        {r.trigger === "ERROR" ? "Error" : "Rage click"}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-ink/65 text-xs max-w-xs truncate">{r.pageUrl}</td>
                    <td className="px-5 py-3 text-ink/50 text-xs font-mono">{r.userId ?? "logged out"}</td>
                    <td className="px-5 py-3 text-ink/50 text-xs">{Math.round(r.durationMs / 1000)}s</td>
                    <td className="px-5 py-3"><ReplayViewer id={r.id} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <h3 className="text-sm font-semibold text-ink mb-3">Recent rage clicks</h3>
      {rageClicks.length === 0 ? (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">None detected yet.</div>
      ) : (
        <div className="bg-white border border-line rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
                  <th className="px-5 py-3">When</th>
                  <th className="px-5 py-3">Page</th>
                  <th className="px-5 py-3">Element</th>
                  <th className="px-5 py-3">Clicks</th>
                  <th className="px-5 py-3">User</th>
                </tr>
              </thead>
              <tbody>
                {rageClicks.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    <td className="px-5 py-3 text-ink/50 font-mono text-xs whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                    <td className="px-5 py-3 text-ink/65 text-xs max-w-xs truncate">{r.pageUrl}</td>
                    <td className="px-5 py-3 font-mono text-xs bg-muted rounded-md px-2 py-1 inline-block">{r.selector}</td>
                    <td className="px-5 py-3 text-coral font-semibold text-xs">{r.clickCount}</td>
                    <td className="px-5 py-3 text-ink/50 text-xs font-mono">{r.userId ?? "logged out"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
