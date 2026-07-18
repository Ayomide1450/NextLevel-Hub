import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

export async function POST() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await prisma.adminUser.update({ where: { id: admin.id }, data: { twoFactorEnabled: false, twoFactorSecret: null } });
  return NextResponse.json({ disabled: true });
}
