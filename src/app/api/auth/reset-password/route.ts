import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { isPasswordStrongEnough } from "@/lib/password-strength";
import { logAuditEvent } from "@/lib/audit-trail";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { escapeHtml } from "@/lib/html-escape";

// POST /api/auth/reset-password — { token, password }. The request step
// (forgot-password) was already rate-limited; this confirm step — where an
// attacker would actually try guessing/brute-forcing a reset token — wasn't.
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`reset-confirm:${ip}`, 10, 15 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts — please try again later." }, { status: 429 });

  const { token, password } = await request.json();
  if (!token || !password) {
    return NextResponse.json({ error: "Token and new password are required." }, { status: 400 });
  }
  if (!isPasswordStrongEnough(password)) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters and include an uppercase letter, a lowercase letter, a number, and a symbol." },
      { status: 400 }
    );
  }

  const record = await prisma.passwordResetToken.findUnique({ where: { token } });
  if (!record || record.expiresAt < new Date()) {
    if (record) await prisma.passwordResetToken.delete({ where: { token } }).catch(() => {});
    return NextResponse.json({ error: "This reset link is invalid or has expired." }, { status: 400 });
  }

  // Block resetting to the exact same password — a reset that changes
  // nothing defeats the point of a reset (e.g. after a suspected compromise).
  const currentUser = await prisma.user.findUnique({ where: { id: record.userId }, select: { passwordHash: true } });
  if (currentUser?.passwordHash) {
    const isSamePassword = await bcrypt.compare(password, currentUser.passwordHash);
    if (isSamePassword) {
      return NextResponse.json({ error: "That's your current password — please choose a different one." }, { status: 400 });
    }
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const [user] = await prisma.$transaction([
    prisma.user.update({
      where: { id: record.userId },
      data: {
        passwordHash,
        // Bumping sessionVersion invalidates every session issued before this
        // moment (see getVerifiedUserId) — a session hijacked before the
        // password was changed doesn't survive the change. Also clear any
        // lockout/forced-reset state, since a successful reset is exactly
        // the recovery path those exist to require.
        sessionVersion: { increment: 1 },
        failedLoginCount: 0,
        lockedUntil: null,
        forcePasswordReset: false,
      },
      select: { email: true, name: true },
    }),
    prisma.passwordResetToken.delete({ where: { token } }),
  ]);

  sendEmail(
    user.email,
    "Your NextLevel Hub password was changed",
    `<p>Hi ${escapeHtml(user.name ?? "")},</p>
     <p>Your password was just changed. If this was you, no action is needed.</p>
     <p>If you did NOT make this change, your account may be compromised — reset your password again immediately
     and contact support.</p>`
  ).catch(() => {}); // best-effort — the reset itself already succeeded regardless

  logAuditEvent({ userId: record.userId, userEmail: user.email, action: "PASSWORD_RESET", request });

  return NextResponse.json({ message: "Password updated. You can now log in." });
}
