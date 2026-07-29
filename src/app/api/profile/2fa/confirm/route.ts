import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { verifyTotpCode } from "@/lib/totp";
import { logAuditEvent } from "@/lib/audit-trail";
import { checkRateLimit } from "@/lib/rate-limit";

// POST /api/profile/2fa/confirm — { code }
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`2fa-confirm:${userId}`, 10, 15 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts — please wait a few minutes." }, { status: 429 });

  const { code } = await request.json();
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { twoFactorSecret: true, email: true } });
  if (!user?.twoFactorSecret) {
    return NextResponse.json({ error: "Start setup first." }, { status: 400 });
  }

  if (!verifyTotpCode(user.twoFactorSecret, code)) {
    return NextResponse.json({ error: "That code doesn't match — check your authenticator app and try again." }, { status: 400 });
  }

  await prisma.user.update({ where: { id: userId }, data: { twoFactorEnabled: true } });
  logAuditEvent({ userId, userEmail: user.email, action: "TWO_FACTOR_ENABLED", request });
  return NextResponse.json({ enabled: true });
}
