import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { generateTotpSecret, buildOtpAuthUri } from "@/lib/totp";

// POST /api/admin/2fa/setup — generates a new secret but does NOT enable 2FA
// yet. It only activates once /confirm verifies the admin actually scanned
// it correctly (see that route) — otherwise a typo during setup could lock
// someone out immediately.
export async function POST() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const secret = generateTotpSecret();
  await prisma.adminUser.update({ where: { id: admin.id }, data: { twoFactorSecret: secret, twoFactorEnabled: false } });

  const adminUser = await prisma.adminUser.findUnique({ where: { id: admin.id }, select: { email: true } });
  const otpauthUri = buildOtpAuthUri(secret, adminUser!.email);

  return NextResponse.json({ secret, otpauthUri });
}
