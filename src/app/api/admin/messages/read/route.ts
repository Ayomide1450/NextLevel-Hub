import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

// POST /api/admin/messages/read — advances this admin's read cursor to now.
// Called when the team chat page is open/focused, so /api/admin/messages/unread
// stops counting messages the admin has already seen.
export async function POST() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await prisma.adminUser.update({ where: { id: admin.id }, data: { lastReadAdminMessageAt: new Date() } });
  return NextResponse.json({ ok: true });
}
