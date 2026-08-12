import ClientRedirect from "@/components/ClientRedirect";
import AppShellClient from "@/components/layout/AppShellClient";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";

// Wraps every /app/* route with the authenticated app shell.
// See Document 03 (3.2 App shell nav) for the nav item list and highlighting rules.
//
// Why the extra check here: this app uses JWT sessions, which are self-contained
// and don't hit the DB to validate on every request — so a browser tab open
// before an account was deleted (e.g. via Prisma Studio, or an admin action)
// would otherwise keep rendering /app/* pages until the JWT naturally expires.
// getVerifiedUserId() confirms the user id in the token still exists in the
// DB; if not, we bounce to login instead of rendering a shell for a ghost user.
//
// Also blocks recruiter-role accounts here specifically (not just in
// middleware, which only reads the JWT's role claim from sign-in time) — a
// role change or this check catching something middleware's cached claim
// missed shouldn't still render the customer app shell for a recruiter.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const userId = await getVerifiedUserId();
  if (!userId) return <ClientRedirect to="/login" />;

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (user?.role === "RECRUITER") return <ClientRedirect to="/recruiter/dashboard" />;

  return <AppShellClient>{children}</AppShellClient>;
}
