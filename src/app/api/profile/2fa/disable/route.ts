import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { logAuditEvent } from "@/lib/audit-trail";
import { verifyTotpCode } from "@/lib/totp";
import { checkRateLimit } from "@/lib/rate-limit";

// A live session alone used to be enough to strip 2FA in one request — a
// hijacked/borrowed session could disable the account's second factor with
// no re-authentication at all. Now requires the current TOTP code, same as
// enabling it, so disabling needs proof you still hold the authenticator.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`2fa-disable:${userId}`, 10, 15 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts — please wait a few minutes." }, { status: 429 });

  const { code } = await request.json().catch(() => ({}));
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { twoFactorSecret: true, twoFactorEnabled: true, email: true } });
  if (!user?.twoFactorEnabled || !user.twoFactorSecret) {
    return NextResponse.json({ error: "2FA isn't enabled." }, { status: 400 });
  }
  if (!code || !verifyTotpCode(user.twoFactorSecret, code)) {
    return NextResponse.json({ error: "That code doesn't match — check your authenticator app and try again." }, { status: 400 });
  }

  await prisma.user.update({ where: { id: userId }, data: { twoFactorEnabled: false, twoFactorSecret: null } });
  logAuditEvent({ userId, userEmail: user.email, action: "TWO_FACTOR_DISABLED", request });
  return NextResponse.json({ disabled: true });
}
