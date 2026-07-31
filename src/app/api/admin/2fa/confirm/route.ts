import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { verifyTotpCode } from "@/lib/totp";
import { checkRateLimit } from "@/lib/rate-limit";
import { logAdminAction } from "@/lib/admin-audit";

// POST /api/admin/2fa/confirm — { code } — verifies the admin's authenticator
// app is actually generating matching codes before turning 2FA on for real.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { allowed } = await checkRateLimit(`2fa-confirm:${admin.id}`, 10, 15 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts — please wait a few minutes." }, { status: 429 });

  const { code } = await request.json();
  const adminUser = await prisma.adminUser.findUnique({ where: { id: admin.id }, select: { twoFactorSecret: true } });
  if (!adminUser?.twoFactorSecret) {
    return NextResponse.json({ error: "Start setup first." }, { status: 400 });
  }

  if (!verifyTotpCode(adminUser.twoFactorSecret, code)) {
    return NextResponse.json({ error: "That code doesn't match — check your authenticator app and try again." }, { status: 400 });
  }

  await prisma.adminUser.update({ where: { id: admin.id }, data: { twoFactorEnabled: true } });

  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "2FA_ENABLED", targetType: "AdminUser", targetId: admin.id });

  return NextResponse.json({ enabled: true });
}
