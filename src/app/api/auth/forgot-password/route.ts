import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { sendPasswordResetEmail, sendOAuthOnlyAccountEmail } from "@/lib/email";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";
const RATE_LIMIT = 5; // per IP, per window
const RATE_WINDOW_MS = 60 * 60 * 1000; // 1 hour

const PROVIDER_LABEL: Record<string, string> = { google: "Google", linkedin: "LinkedIn" };

// POST /api/auth/forgot-password — { email }
// Always returns a generic success message — never reveals whether the email
// has an account, to avoid letting someone probe your user list via the API
// response itself. What actually gets emailed can differ (a real reset link,
// vs. a "this account has no password, use Google instead" explanation) —
// only the account's own owner ever sees that, since it only reaches their inbox.
export async function POST(request: Request) {
  const { email } = await request.json();
  if (!email) return NextResponse.json({ error: "Email is required." }, { status: 400 });

  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`forgot-password:${ip}`, RATE_LIMIT, RATE_WINDOW_MS);
  if (!allowed) {
    return NextResponse.json({ message: "If that email has an account, a reset link is on its way." });
  }

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });

  if (user && user.passwordHash) {
    await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });

    const token = crypto.randomBytes(32).toString("hex");
    await prisma.passwordResetToken.create({
      data: { userId: user.id, token, expiresAt: new Date(Date.now() + 60 * 60 * 1000) }, // 1h
    });
    await sendPasswordResetEmail(user.email, `${APP_URL}/reset-password/${token}`);
  } else if (user && !user.passwordHash) {
    // Account exists but was created via Google/LinkedIn — no password to
    // reset. Previously this silently sent nothing, leaving the person with
    // zero explanation for why "forgot password" appeared to do nothing.
    const account = await prisma.account.findFirst({ where: { userId: user.id } });
    const provider = PROVIDER_LABEL[account?.provider ?? ""] ?? "Google or LinkedIn";
    await sendOAuthOnlyAccountEmail(user.email, provider);
  }

  return NextResponse.json({ message: "If that email has an account, a reset link is on its way." });
}
