import bcrypt from "bcryptjs";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { sendVerificationEmail } from "@/lib/email";
import { isValidEmail, normalizeEmailForDuplicateCheck } from "@/lib/validate-email";
import { safeTeamInviteCallbackUrl } from "@/lib/safe-callback-url";
import { isPasswordStrongEnough } from "@/lib/password-strength";

export class InvalidEmail extends Error {}
export class PasswordTooWeak extends Error {}
export class EmailAlreadyExists extends Error {}

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";
const VERIFICATION_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Core registration logic, extracted out of the route handler for the same
 * reason as verifyUserCredentials — testable in plain Node without pulling
 * in next/server. The route handler just calls this and maps the specific
 * errors to HTTP status codes.
 */
export async function registerUser({
  name,
  email,
  password,
  role,
  country,
  careerInterests,
  company,
  verificationCallbackUrl,
}: {
  name: string;
  email: string;
  password: string;
  role?: "USER" | "RECRUITER";
  country?: string;
  careerInterests?: string[];
  company?: string;
  verificationCallbackUrl?: string | null;
}) {
  if (!isPasswordStrongEnough(password)) throw new PasswordTooWeak();
  if (!isValidEmail(email)) throw new InvalidEmail();

  // Case-insensitive, and Gmail-dot/plus-tag-insensitive — see
  // normalizeEmailForDuplicateCheck for why this matters.
  const normalizedEmail = normalizeEmailForDuplicateCheck(email);
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) throw new EmailAlreadyExists();

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      email: normalizedEmail,
      name,
      passwordHash,
      role: role ?? "USER",
      // Pre-seeded from the signup wizard's "what are you looking for" /
      // "where are you based" steps, if provided — so /app/onboarding can
      // skip questions already answered instead of asking twice.
      profile: { create: { fullName: name, country: country || undefined, careerInterests: careerInterests ?? [], company: company || undefined, verificationStatus: role === "RECRUITER" ? "PENDING" : "APPROVED" } },
    },
  });

  const token = crypto.randomBytes(32).toString("hex");
  const code = crypto.randomInt(100000, 999999).toString();
  await prisma.verificationToken.create({
    data: { identifier: user.email, token, code, expires: new Date(Date.now() + VERIFICATION_WINDOW_MS) },
  });
  const callbackUrl = safeTeamInviteCallbackUrl(verificationCallbackUrl);
  const verifyUrl = `${APP_URL}/verify-email/${token}${callbackUrl ? `?callbackUrl=${encodeURIComponent(callbackUrl)}` : ""}`;
  await sendVerificationEmail(user.email, verifyUrl, code);

  return { id: user.id, email: user.email };
}
