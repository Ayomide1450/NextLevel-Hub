import { NextResponse } from "next/server";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { sendEmailChangeConfirmation } from "@/lib/email";
import { isValidEmail, normalizeEmailForDuplicateCheck } from "@/lib/validate-email";
import { checkRateLimit } from "@/lib/rate-limit";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// POST /api/account/change-email — { currentPassword, newEmail }
// Requires the current password (standard practice before changing a
// sensitive account setting) and sends a confirmation link to the NEW
// address — the email itself never changes until that link is clicked,
// see /api/account/confirm-email-change.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`change-email:${userId}`, 5, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts. Please try again later." }, { status: 429 });

  const { currentPassword, newEmail } = await request.json();
  if (!currentPassword || !newEmail) {
    return NextResponse.json({ error: "Current password and new email are required." }, { status: 400 });
  }
  if (!isValidEmail(newEmail)) {
    return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.passwordHash) {
    return NextResponse.json({ error: "This account doesn't have a password set — contact support to change your email." }, { status: 400 });
  }

  const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isValid) return NextResponse.json({ error: "Incorrect password." }, { status: 400 });

  const normalizedNewEmail = normalizeEmailForDuplicateCheck(newEmail);
  if (normalizedNewEmail === user.email) {
    return NextResponse.json({ error: "That's already your current email." }, { status: 400 });
  }

  const existing = await prisma.user.findUnique({ where: { email: normalizedNewEmail } });
  if (existing) {
    return NextResponse.json({ error: "That email is already in use by another account." }, { status: 409 });
  }

  await prisma.emailChangeRequest.deleteMany({ where: { userId } });

  const token = crypto.randomBytes(32).toString("hex");
  await prisma.emailChangeRequest.create({
    data: { userId, newEmail: normalizedNewEmail, token, expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
  });

  await sendEmailChangeConfirmation(normalizedNewEmail, `${APP_URL}/confirm-email-change/${token}`);

  return NextResponse.json({ message: `Check ${normalizedNewEmail} for a confirmation link.` });
}
