// Pure role-hierarchy logic only — deliberately zero imports. This file gets
// imported by client components (AdminSidebar, DeletionRequestRow) AND by
// test files that run in plain Node outside Next.js's runtime, so it must
// never pull in anything like next-auth or Prisma. Session-fetching helpers
// that DO need those live in ./admin-session.ts instead.
export type AdminRole = "STAFF" | "MANAGER" | "MASTER" | "WEB_MASTER";

const RANK: Record<AdminRole, number> = { STAFF: 1, MANAGER: 2, MASTER: 3, WEB_MASTER: 4 };

/** True if `role` is at least as senior as `minimum` (STAFF < MANAGER < MASTER < WEB_MASTER). */
export function hasAdminRank(role: string | undefined | null, minimum: AdminRole): boolean {
  if (!role || !(role in RANK)) return false;
  return RANK[role as AdminRole] >= RANK[minimum];
}
