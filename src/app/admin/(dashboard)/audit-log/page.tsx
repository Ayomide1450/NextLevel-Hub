import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

// MANAGER+ only — Staff can act, but reviewing everyone's actions (including
// other Staff and Managers) is oversight-level visibility.
export default async function AdminAuditLogPage() {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) redirect("/admin");

  const entries = await prisma.adminAuditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Admin Audit Log</h2>
      <p className="text-sm text-ink/60 mb-6">
        Who did what, when — covers account security actions, opportunity deletions, and admin account changes.
        Most recent 200 entries.
      </p>

      {entries.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">Nothing logged yet.</div>
      )}

      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
              <th className="px-5 py-3">When</th>
              <th className="px-5 py-3">Admin</th>
              <th className="px-5 py-3">Action</th>
              <th className="px-5 py-3">Target</th>
              <th className="px-5 py-3">Details</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id} className="border-t border-line">
                <td className="px-5 py-3 text-ink/50 font-mono text-xs whitespace-nowrap">{e.createdAt.toLocaleString()}</td>
                <td className="px-5 py-3 text-ink font-medium">{e.adminName}</td>
                <td className="px-5 py-3"><span className="font-mono text-xs bg-muted px-2 py-1 rounded-md">{e.action}</span></td>
                <td className="px-5 py-3 text-ink/60 text-xs">{e.targetType}</td>
                <td className="px-5 py-3 text-ink/60 text-xs">{e.details || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
