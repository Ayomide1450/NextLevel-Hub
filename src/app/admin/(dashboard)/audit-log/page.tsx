import ClientRedirect from "@/components/ClientRedirect";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { formatDateTime } from "@/lib/format";
import AuditLogSearch from "./AuditLogSearch";

// MANAGER+ only — Staff can act, but reviewing everyone's actions (including
// other Staff and Managers) is oversight-level visibility.
export default async function AdminAuditLogPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return <ClientRedirect to="/admin" />;

  const { q } = await searchParams;

  const entries = await prisma.adminAuditLog.findMany({
    where: q
      ? {
          OR: [
            { adminName: { contains: q, mode: "insensitive" } },
            { action: { contains: q, mode: "insensitive" } },
            { targetType: { contains: q, mode: "insensitive" } },
            { details: { contains: q, mode: "insensitive" } },
          ],
        }
      : undefined,
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Admin audit log</h2>
      <p className="text-sm text-ink/65 mb-4">
        Who did what, when — covers account security actions, opportunity deletions, and admin account changes.
        Most recent 200 entries{q ? " matching your search" : ""}.
      </p>

      <AuditLogSearch />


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
                <td className="px-5 py-3 text-ink/50 font-mono text-xs whitespace-nowrap">{formatDateTime(e.createdAt)}</td>
                <td className="px-5 py-3 text-ink font-medium">{e.adminName}</td>
                <td className="px-5 py-3"><span className="font-mono text-xs bg-muted px-2 py-1 rounded-md">{e.action}</span></td>
                <td className="px-5 py-3 text-ink/65 text-xs">{e.targetType}</td>
                <td className="px-5 py-3 text-ink/65 text-xs">{e.details || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
