import { redirect } from "next/navigation";
import { headers } from "next/headers";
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

  // Server-side half of the profile-photo mandate — AdminShellClient's
  // useEffect redirect only fires after the page has already rendered and
  // been sent to the client, so a photo-less admin briefly sees (and a
  // slow/blocked client script would let them keep using) the real page.
  // Redirecting here, from a fresh DB read, closes that gap; the client
  // check stays too since it also drives the sidebar/nav UI state.
  const pathname = (await headers()).get("x-pathname") ?? "";
  if (!admin.image && pathname !== "/admin/profile") redirect("/admin/profile");

  return <AdminShellClient role={admin.role} hasProfilePhoto={!!admin.image}>{children}</AdminShellClient>;
}
