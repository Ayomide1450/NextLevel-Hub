import { redirect } from "next/navigation";
import AppShellClient from "@/components/layout/AppShellClient";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// Wraps every /app/* route with the authenticated app shell.
// See Document 03 (3.2 App shell nav) for the nav item list and highlighting rules.
//
// Why the extra check here: this app uses JWT sessions, which are self-contained
// and don't hit the DB to validate on every request — so a browser tab open
// before an account was deleted (e.g. via Prisma Studio, or an admin action)
// would otherwise keep rendering /app/* pages until the JWT naturally expires.
// getVerifiedUserId() confirms the user id in the token still exists in the
// DB; if not, we bounce to login instead of rendering a shell for a ghost user.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const userId = await getVerifiedUserId();
  if (!userId) redirect("/login");

  return <AppShellClient>{children}</AppShellClient>;
}
