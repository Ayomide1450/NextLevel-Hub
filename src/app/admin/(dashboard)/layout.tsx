import ClientRedirect from "@/components/ClientRedirect";
import AdminShellClient from "@/components/layout/AdminShellClient";
import { getVerifiedAdmin } from "@/lib/admin-session";

// Separate shell from the user app (see Document 03, 3.3 Admin nav).
// proxy.ts already blocks non-admin-session access to /admin/* at the
// edge, but that only checks the JWT's accountType flag — it can't see
// whether the AdminUser row still exists in the DB. This extra check closes
// that gap (same reasoning as the /app/* layout's getVerifiedUserId call):
// an admin account removed mid-session shouldn't keep rendering this shell
// until the token naturally expires.
//
// NOTE: a server-side redirect() half of the profile-photo mandate was
// tried here and reverted — investigation found redirect() calls from
// Server Components in this app aren't producing real HTTP redirects
// (reproduces even in a from-scratch `next build && next start`, with
// Sentry's wrapping disabled, and in a minimal unrelated test page — root
// cause still unknown). On production specifically it caused /admin/profile
// to render blank. AdminShellClient's client-side useEffect redirect is the
// only enforcement for now; revisit once the redirect() issue is fixed.
export default async function AdminDashboardLayout({ children }: { children: React.ReactNode }) {
  const admin = await getVerifiedAdmin();
  if (!admin) return <ClientRedirect to="/admin/login" />;

  return <AdminShellClient role={admin.role} hasProfilePhoto={!!admin.image}>{children}</AdminShellClient>;
}
