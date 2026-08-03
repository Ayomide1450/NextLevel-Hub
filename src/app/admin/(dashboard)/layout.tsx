import { redirect } from "next/navigation";
import AdminShellClient from "@/components/layout/AdminShellClient";
import { getVerifiedAdmin } from "@/lib/admin-session";

// Separate shell from the user app (see Document 03, 3.3 Admin nav).
// proxy.ts already blocks non-admin-session access to /admin/* at the
// edge, but that only checks the JWT's accountType flag — it can't see
// whether the AdminUser row still exists in the DB. This extra check closes
// that gap (same reasoning as the /app/* layout's getVerifiedUserId call):
// an admin account removed mid-session shouldn't keep rendering this shell
// until the token naturally expires.
export default async function AdminDashboardLayout({ children }: { children: React.ReactNode }) {
  const admin = await getVerifiedAdmin();
  if (!admin) redirect("/admin/login");

  return <AdminShellClient role={admin.role} hasProfilePhoto={!!admin.image}>{children}</AdminShellClient>;
}
