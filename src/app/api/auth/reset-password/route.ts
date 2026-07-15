import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";

// POST /api/auth/reset-password — { token, password }
export async function POST(request: Request) {
  const { token, password } = await request.json();
  if (!token || !password) {
    return NextResponse.json({ error: "Token and new password are required." }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 });
  }

  const record = await prisma.passwordResetToken.findUnique({ where: { token } });
  if (!record || record.expiresAt < new Date()) {
    if (record) await prisma.passwordResetToken.delete({ where: { token } }).catch(() => {});
    return NextResponse.json({ error: "This reset link is invalid or has expired." }, { status: 400 });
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
    `<p>Hi ${user.name ?? ""},</p>
     <p>Your password was just changed. If this was you, no action is needed.</p>
     <p>If you did NOT make this change, your account may be compromised — reset your password again immediately
     and contact support.</p>`
  ).catch(() => {}); // best-effort — the reset itself already succeeded regardless

  return NextResponse.json({ message: "Password updated. You can now log in." });
}
