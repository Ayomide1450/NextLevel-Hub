import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { sendVerificationEmail } from "@/lib/email";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// POST /api/auth/resend-verification — { email }
// Always returns a generic success message, whether or not the email exists
// or is already verified — avoids leaking which emails have accounts.
export async function POST(request: Request) {
  const { email } = await request.json();
  if (!email) return NextResponse.json({ error: "Email is required." }, { status: 400 });

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });

  if (user && !user.emailVerified) {
    // Clear any previous unused tokens for this email so old links stop working.
    await prisma.verificationToken.deleteMany({ where: { identifier: user.email } });

    const token = crypto.randomBytes(32).toString("hex");
    await prisma.verificationToken.create({
      data: { identifier: user.email, token, expires: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    });
    await sendVerificationEmail(user.email, `${APP_URL}/verify-email/${token}`);
  }

  return NextResponse.json({ message: "If that email needs verifying, a new link is on its way." });
}
