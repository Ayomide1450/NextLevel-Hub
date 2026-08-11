import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import ClientRedirect from "@/components/ClientRedirect";
import AdminAccountsClient from "./AdminAccountsClient";

export default async function AdminAccountsPage() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return <ClientRedirect to="/admin" />; // only Master Admins manage other admins

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [admins, actionCounts] = await Promise.all([
    prisma.adminUser.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, email: true, role: true, createdAt: true, lastActiveAt: true },
    }),
    // AdminAuditLog.action is a free-form string (see logAdminAction), so this
    // is a plain per-admin total rather than a breakdown by action category.
    prisma.adminAuditLog.groupBy({
      by: ["adminId"],
      where: { createdAt: { gte: thirtyDaysAgo } },
      _count: { _all: true },
    }),
  ]);
  const actionCountByAdminId = new Map(actionCounts.map((c) => [c.adminId, c._count._all]));

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Admin accounts</h2>
      <p className="text-sm text-ink/65 mb-6">
        Only Master Admins can create or change admin accounts. There&apos;s no self-service admin signup.
      </p>
      <AdminAccountsClient
        currentAdminId={admin.id}
        initialAdmins={admins.map((a) => ({
          ...a,
          createdAt: a.createdAt.toISOString(),
          lastActiveAt: a.lastActiveAt?.toISOString() ?? null,
          actionsLast30d: actionCountByAdminId.get(a.id) ?? 0,
        }))}
      />
    </div>
  );
}
