import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { verifyTotpCode } from "@/lib/totp";
import { checkRateLimit } from "@/lib/rate-limit";
import { logAdminAction } from "@/lib/admin-audit";

// Requires the current TOTP code, same reasoning as the customer-facing
// route — a live admin session alone previously let anyone with it strip
// 2FA off the account in one click, no re-authentication required.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { allowed } = await checkRateLimit(`2fa-disable:${admin.id}`, 10, 15 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts — please wait a few minutes." }, { status: 429 });

  const { code } = await request.json().catch(() => ({}));
  const adminUser = await prisma.adminUser.findUnique({ where: { id: admin.id }, select: { twoFactorSecret: true, twoFactorEnabled: true } });
  if (!adminUser?.twoFactorEnabled || !adminUser.twoFactorSecret) {
    return NextResponse.json({ error: "2FA isn't enabled." }, { status: 400 });
  }
  if (!code || !verifyTotpCode(adminUser.twoFactorSecret, code)) {
    return NextResponse.json({ error: "That code doesn't match — check your authenticator app and try again." }, { status: 400 });
  }

  await prisma.adminUser.update({ where: { id: admin.id }, data: { twoFactorEnabled: false, twoFactorSecret: null } });

  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "2FA_DISABLED", targetType: "AdminUser", targetId: admin.id });

  return NextResponse.json({ disabled: true });
}
