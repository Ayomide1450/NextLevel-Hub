import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { sendPasswordResetEmail, sendSetPasswordEmail } from "@/lib/email";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";
const RATE_LIMIT = 5; // per IP, per window
const RATE_WINDOW_MS = 60 * 60 * 1000; // 1 hour

// POST /api/auth/forgot-password — { email }
// Always returns a generic success message — never reveals whether the email
// has an account, to avoid letting someone probe your user list via the API
// response itself.
//
// For an account created via Google/LinkedIn (no password at all), this
// doesn't just explain "there's nothing to reset" — it sends a real,
// working link to SET a password for the first time. That's strictly
// additive: the account keeps working with Google/LinkedIn exactly as
// before, and now also has the option to log in with a password too.
export async function POST(request: Request) {
  const { email } = await request.json();
  if (!email) return NextResponse.json({ error: "Email is required." }, { status: 400 });

  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`forgot-password:${ip}`, RATE_LIMIT, RATE_WINDOW_MS);
  if (!allowed) {
    return NextResponse.json({ message: "If that email has an account, a reset link is on its way." });
  }

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });

  if (user) {
    await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });

    const token = crypto.randomBytes(32).toString("hex");
    await prisma.passwordResetToken.create({
      data: { userId: user.id, token, expiresAt: new Date(Date.now() + 60 * 60 * 1000) }, // 1h
    });

    if (user.passwordHash) {
      await sendPasswordResetEmail(user.email, `${APP_URL}/reset-password/${token}`);
    } else {
      // OAuth-only account — same reset-password page and token handle this
      // fine (setting a password where none existed is identical, mechanically,
      // to replacing one), just with wording that reflects what's actually happening.
      const account = await prisma.account.findFirst({ where: { userId: user.id } });
      const provider = account?.provider === "linkedin" ? "LinkedIn" : "Google";
      await sendSetPasswordEmail(user.email, `${APP_URL}/reset-password/${token}`, provider);
    }
  }

  return NextResponse.json({ message: "If that email has an account, a reset link is on its way." });
}
