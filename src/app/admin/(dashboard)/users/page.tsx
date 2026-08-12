import Link from "next/link";
import ClientRedirect from "@/components/ClientRedirect";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { formatDateOnly } from "@/lib/format";
import UserRoleSelect from "@/components/ui/UserRoleSelect";
import UserSecurityActions from "@/components/ui/UserSecurityActions";
import CompanyVerifyBadge from "@/components/ui/CompanyVerifyBadge";
import Pagination from "@/components/ui/Pagination";

const PAGE_SIZE = 25;

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; page?: string }>;
}) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return <ClientRedirect to="/admin" />;

  const { role, page } = await searchParams;
  const roleFilter = role && ["USER", "PREMIUM", "RECRUITER"].includes(role) ? role : undefined;
  const currentPage = Math.max(1, parseInt(page || "1", 10) || 1);
  // "PREMIUM" isn't purely a role value here — grantPremiumForReference()
  // (src/lib/premium.ts) only ever extends premiumUntil on a paying
  // customer, it never flips role. Filtering by role alone hid every real
  // paying customer from this list (their role stays "USER" forever).
  const where =
    roleFilter === "PREMIUM"
      ? { OR: [{ role: "PREMIUM" as const }, { premiumUntil: { gt: new Date() } }] }
      : roleFilter
        ? { role: roleFilter as never }
        : {};

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: { profile: { select: { company: true, companyVerified: true } } },
      skip: (currentPage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.user.count({ where }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const filters = [
    { label: "All", value: undefined },
    { label: "Users", value: "USER" },
    { label: "Premium", value: "PREMIUM" },
    { label: "Recruiters", value: "RECRUITER" },
  ];

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display text-2xl text-ink font-semibold">Customers ({total})</h2>
      </div>
      <div className="flex gap-2 mb-5">
        {filters.map((f) => (
          <Link
            key={f.label}
            href={f.value ? `/admin/users?role=${f.value}` : "/admin/users"}
            className={`text-xs font-semibold px-3 py-1.5 rounded-lg ${
              roleFilter === f.value ? "bg-ink text-white" : "bg-muted text-ink/65"
            }`}
          >
            {f.label}
          </Link>
        ))}
      </div>
      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
              <th className="px-5 py-3">Name</th>
              <th className="px-5 py-3">Company</th>
              <th className="px-5 py-3">Email</th>
              <th className="px-5 py-3">Joined</th>
              <th className="px-5 py-3">Role</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3">Security actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const isLocked = u.lockedUntil && u.lockedUntil > new Date();
              // Paid-but-role-still-"USER" is the normal case (see the
              // where-clause comment above) — show it here too, not just
              // when the Premium filter happens to be active.
              const paidPremium = u.role !== "PREMIUM" && u.premiumUntil != null && u.premiumUntil > new Date();
              return (
                <tr key={u.id} className="border-t border-line">
                  <td className="px-5 py-3 font-medium text-ink">{u.name || "—"}</td>
                  <td className="px-5 py-3 text-ink/65">
                    {u.profile?.company ? (
                      <CompanyVerifyBadge userId={u.id} company={u.profile.company} verified={u.profile.companyVerified ?? false} />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-5 py-3 text-ink/65">{u.email}</td>
                  <td className="px-5 py-3 text-ink/65 font-mono text-xs">{formatDateOnly(u.createdAt)}</td>
                  <td className="px-5 py-3">
                    <UserRoleSelect id={u.id} role={u.role} />
                    {paidPremium && (
                      <span className="block text-[10px] text-teal font-semibold mt-1">
                        Premium until {formatDateOnly(u.premiumUntil!)}
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-xs">
                    {u.suspended && <span className="text-coral font-semibold">Suspended</span>}
                    {!u.suspended && isLocked && <span className="text-gold font-semibold">Locked</span>}
                    {!u.suspended && !isLocked && u.forcePasswordReset && <span className="text-ink/50">Reset required</span>}
                    {!u.suspended && !isLocked && !u.forcePasswordReset && !u.emailVerified && (
                      <span className="text-gold font-semibold">Unverified</span>
                    )}
                    {!u.suspended && !isLocked && !u.forcePasswordReset && u.emailVerified && <span className="text-teal">OK</span>}
                  </td>
                  <td className="px-5 py-3">
                    <UserSecurityActions
                      id={u.id}
                      suspended={u.suspended}
                      lockedUntil={u.lockedUntil?.toISOString() ?? null}
                      forcePasswordReset={u.forcePasswordReset}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
      <Pagination currentPage={currentPage} totalPages={totalPages} />
    </div>
  );
}
