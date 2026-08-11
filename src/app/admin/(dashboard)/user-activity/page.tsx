import Link from "next/link";
import ClientRedirect from "@/components/ClientRedirect";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { formatDateTime } from "@/lib/format";
import { Download } from "lucide-react";
import AuditLogSearch from "../audit-log/AuditLogSearch";

// MANAGER+ — same oversight level as the admin audit log. This is the
// CUSTOMER-side counterpart: sensitive account actions (email change,
// password reset, payment, login, 2FA, account deletion, logout-everywhere)
// that a user could later dispute ("I never did that") — see AuditTrail in
// schema.prisma for why it's deliberately not tied to User via a real FK.
export default async function UserActivityPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return <ClientRedirect to="/admin" />;

  const { q } = await searchParams;

  const entries = await prisma.auditTrail.findMany({
    where: q
      ? {
          OR: [
            { userEmail: { contains: q, mode: "insensitive" } },
            { action: { contains: q, mode: "insensitive" } },
            { details: { contains: q, mode: "insensitive" } },
          ],
        }
      : undefined,
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return (
    <div>
      <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
        <h2 className="font-display text-2xl text-ink font-semibold">User activity</h2>
        <Link
          href="/api/admin/user-activity/export"
          className="flex items-center gap-1.5 text-xs font-semibold text-ink/60 hover:text-ink border border-line-2 rounded-lg px-3 py-2"
        >
          <Download size={13} /> Export CSV
        </Link>
      </div>
      <p className="text-sm text-ink/65 mb-4">
        Sensitive account actions by customers — email changes, password resets, payments, logins, 2FA, account
        deletion — for resolving &quot;I never did that&quot; disputes. Most recent 200 entries{q ? " matching your search" : ""}.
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
                <th className="px-5 py-3">User</th>
                <th className="px-5 py-3">Action</th>
                <th className="px-5 py-3">Details</th>
                <th className="px-5 py-3">IP</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-t border-line">
                  <td className="px-5 py-3 text-ink/50 font-mono text-xs whitespace-nowrap">{formatDateTime(e.createdAt)}</td>
                  <td className="px-5 py-3 text-ink font-medium">{e.userEmail}</td>
                  <td className="px-5 py-3"><span className="font-mono text-xs bg-muted px-2 py-1 rounded-md">{e.action}</span></td>
                  <td className="px-5 py-3 text-ink/65 text-xs">{e.details || "—"}</td>
                  <td className="px-5 py-3 text-ink/40 text-xs font-mono">{e.ip || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
