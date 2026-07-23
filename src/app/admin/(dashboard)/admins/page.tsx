import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { redirect } from "next/navigation";
import AdminAccountsClient from "./AdminAccountsClient";

export default async function AdminAccountsPage() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) redirect("/admin"); // only Master Admins manage other admins

  const admins = await prisma.adminUser.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, email: true, role: true, createdAt: true },
  });

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Admin accounts</h2>
      <p className="text-sm text-ink/65 mb-6">
        Only Master Admins can create or change admin accounts. There&apos;s no self-service admin signup.
      </p>
      <AdminAccountsClient
        currentAdminId={admin.id}
        initialAdmins={admins.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() }))}
      />
    </div>
  );
}
