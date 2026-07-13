import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { sendPasswordResetEmail } from "@/lib/email";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// POST /api/auth/forgot-password — { email }
// Always returns a generic success message — never reveals whether the email
// has an account, to avoid letting someone probe your user list.
export async function POST(request: Request) {
  const { email } = await request.json();
  if (!email) return NextResponse.json({ error: "Email is required." }, { status: 400 });

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });

  if (user && user.passwordHash) {
    // OAuth-only users have no passwordHash — nothing to reset, so we skip sending
    // (still return the generic message below either way).
    await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });

    const token = crypto.randomBytes(32).toString("hex");
    await prisma.passwordResetToken.create({
      data: { userId: user.id, token, expiresAt: new Date(Date.now() + 60 * 60 * 1000) }, // 1h
    });
    await sendPasswordResetEmail(user.email, `${APP_URL}/reset-password/${token}`);
  }

  return NextResponse.json({ message: "If that email has an account, a reset link is on its way." });
}
