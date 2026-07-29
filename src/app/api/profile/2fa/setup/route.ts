import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { generateTotpSecret, buildOtpAuthUri } from "@/lib/totp";
import { checkRateLimit } from "@/lib/rate-limit";

// POST /api/profile/2fa/setup — mirrors the admin 2FA setup route. Generates
// a secret but doesn't enable 2FA until /confirm verifies it was scanned
// correctly — otherwise a typo during setup could lock someone out immediately.
export async function POST() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`2fa-setup:${userId}`, 10, 15 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts — please wait a few minutes." }, { status: 429 });

  const secret = generateTotpSecret();
  await prisma.user.update({ where: { id: userId }, data: { twoFactorSecret: secret, twoFactorEnabled: false } });

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  const otpauthUri = buildOtpAuthUri(secret, user!.email);

  return NextResponse.json({ secret, otpauthUri });
}
