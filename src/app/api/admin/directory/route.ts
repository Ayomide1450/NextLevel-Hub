import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { resolveDisplayName } from "@/lib/admin-roles";

// GET /api/admin/directory — STAFF+ accessible people-picker list (id/name/
// role only, no email/credentials) for starting a DM or inviting someone
// into a custom channel. Distinct from GET /api/admin/admins, which is
// MASTER-only and returns full account-management detail — that route is
// deliberately too restrictive for "who can I message," which every admin
// needs regardless of rank.
export async function GET() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const admins = await prisma.adminUser.findMany({
    where: { id: { not: admin.id }, suspended: false },
    orderBy: { name: "asc" },
    select: { id: true, name: true, displayName: true, role: true },
  });
  return NextResponse.json({ admins: admins.map((a) => ({ id: a.id, role: a.role, name: resolveDisplayName(a) })) });
}
