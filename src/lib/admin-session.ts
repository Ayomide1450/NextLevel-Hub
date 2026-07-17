import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { hasAdminRank, type AdminRole } from "@/lib/admin-roles";

/**
 * Verifies the current session is a real admin session AND that the
 * AdminUser row still exists (same class of protection as getVerifiedUserId
 * for regular users — a JWT can outlive the row it points to, e.g. after an
 * admin account is removed). Returns null if not a valid, sufficiently
 * senior admin session; otherwise returns { id, role }.
 * Use this in every admin server action — middleware only guards page loads,
 * not server actions called directly from a form.
 */
export async function getVerifiedAdmin(minimum: AdminRole = "STAFF"): Promise<{ id: string; role: AdminRole; name: string } | null> {
  const session = await auth();
  const user = session?.user as { id?: string; accountType?: string; role?: string } | undefined;
  if (!user?.id || user.accountType !== "admin") return null;

  const admin = await prisma.adminUser.findUnique({ where: { id: user.id }, select: { id: true, role: true, name: true } });
  if (!admin || !hasAdminRank(admin.role, minimum)) return null;

  return admin as { id: string; role: AdminRole; name: string };
}

/** Throws if the session isn't a sufficiently senior admin — convenient for server actions that should hard-fail. */
export async function requireAdmin(minimum: AdminRole = "STAFF"): Promise<{ id: string; role: AdminRole; name: string }> {
  const admin = await getVerifiedAdmin(minimum);
  if (!admin) throw new Error("Forbidden — insufficient admin privileges.");
  return admin;
}
