import { prisma } from "@/lib/prisma";
import UserRoleSelect from "@/components/ui/UserRoleSelect";

export default async function AdminUsersPage() {
  const users = await prisma.user.findMany({ orderBy: { createdAt: "desc" } });

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-6">Customers ({users.length})</h2>
      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
              <th className="px-5 py-3">Name</th>
              <th className="px-5 py-3">Email</th>
              <th className="px-5 py-3">Joined</th>
              <th className="px-5 py-3">Role</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-line">
                <td className="px-5 py-3 font-medium text-ink">{u.name || "—"}</td>
                <td className="px-5 py-3 text-ink/60">{u.email}</td>
                <td className="px-5 py-3 text-ink/60 font-mono text-xs">{u.createdAt.toLocaleDateString()}</td>
                <td className="px-5 py-3"><UserRoleSelect id={u.id} role={u.role} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
