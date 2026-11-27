import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { sendVerificationEmail } from "@/lib/email";
import { safeTeamInviteCallbackUrl } from "@/lib/safe-callback-url";
import { checkRateLimit } from "@/lib/rate-limit";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";
const RATE_LIMIT = 3; // resends per email, per window
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

// POST /api/auth/resend-verification — { email }
// Always returns a generic success message, whether or not the email exists
// or is already verified — avoids leaking which emails have accounts.
export async function POST(request: Request) {
  const { email, callbackUrl } = await request.json();
  if (!email) return NextResponse.json({ error: "Email is required." }, { status: 400 });

  // Keyed by email (not IP) — the goal here is protecting one person's inbox
  // from being flooded, regardless of which IP the requests come from.
  const { allowed } = await checkRateLimit(`resend-verify:${email.toLowerCase()}`, RATE_LIMIT, RATE_WINDOW_MS);
  if (!allowed) {
    return NextResponse.json({ message: "If that email needs verifying, a new link is on its way." });
  }

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });

  if (user && !user.emailVerified) {
    // Clear any previous unused tokens for this email so old links/codes stop working.
    await prisma.verificationToken.deleteMany({ where: { identifier: user.email } });

    const token = crypto.randomBytes(32).toString("hex");
    const code = crypto.randomInt(100000, 999999).toString();
    await prisma.verificationToken.create({
      data: { identifier: user.email, token, code, expires: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });
    const safeCallbackUrl = safeTeamInviteCallbackUrl(typeof callbackUrl === "string" ? callbackUrl : null);
    const verifyUrl = `${APP_URL}/verify-email/${token}${safeCallbackUrl ? `?callbackUrl=${encodeURIComponent(safeCallbackUrl)}` : ""}`;
    await sendVerificationEmail(user.email, verifyUrl, code);
  }

  return NextResponse.json({ message: "If that email needs verifying, a new link is on its way." });
}
