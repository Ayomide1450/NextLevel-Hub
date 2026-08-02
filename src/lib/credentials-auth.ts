import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { normalizeEmailForDuplicateCheck } from "@/lib/validate-email";
import { sendEmail } from "@/lib/email";
import { verifyTotpCode } from "@/lib/totp";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_TOTP_ATTEMPTS = 5;
const TOTP_LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

/** Thrown when credentials are correct but the account's email isn't verified yet. */
export class EmailNotVerified extends Error {}
/** Thrown when the account is temporarily locked from too many failed attempts. */
export class AccountLocked extends Error {
  constructor(public retryAfterMs: number) {
    super("Account locked");
  }
}
/** Thrown when an admin has suspended this account. */
export class AccountSuspended extends Error {}
/** Thrown when an admin has required this account to reset its password before logging in again. */
export class PasswordResetRequired extends Error {}
/** Thrown when the admin has 2FA enabled and no code was submitted yet — the client should prompt for one. */
export class TwoFactorRequired extends Error {}
/** Thrown when a 2FA code was submitted but doesn't match. */
export class InvalidTwoFactorCode extends Error {}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

export type VerifiedUser = { id: string; email: string; name: string | null; image: string | null; role: string; sessionVersion: number };
export type VerifiedAdmin = { id: string; email: string; name: string; role: string };

/**
 * Checks customer login credentials against the User table. Extracted out
 * of auth.ts's authorize() callback specifically so it's unit-testable —
 * anything that imports next-auth directly pulls in next/server, which
 * can't be loaded outside Next.js's own runtime (breaks under Vitest).
 * This file only imports bcryptjs + Prisma, both plain Node libraries.
 *
 * Returns null for "wrong email or password" (deliberately vague — never
 * reveal which part was wrong, or whether the email exists at all).
 * Throws specific errors for everything else — verified accounts get precise
 * feedback since you've already proven you know the password, or (for
 * lockout/suspension) because clearly telling a legitimate user why they're
 * blocked is worth the very small enumeration cost of confirming the account
 * exists (the same trade-off GitHub/Google make).
 */
export async function verifyUserCredentials(email: string, password: string, code?: string): Promise<VerifiedUser | null> {
  const user = await prisma.user.findUnique({ where: { email: normalizeEmailForDuplicateCheck(email) } });

  // No account, or an OAuth-only account with no password set.
  if (!user || !user.passwordHash) return null;

  if (user.suspended) throw new AccountSuspended();

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new AccountLocked(user.lockedUntil.getTime() - Date.now());
  }

  const isValid = await bcrypt.compare(password, user.passwordHash);

  if (!isValid) {
    const newCount = user.failedLoginCount + 1;
    const shouldLock = newCount >= MAX_FAILED_ATTEMPTS;
    const newLockoutCount = shouldLock ? user.lockoutCount + 1 : user.lockoutCount;
    // A single lockout is often just someone mistyping their password
    // repeatedly — not alarming on its own. A SECOND (or later) lockout on
    // the same account is a real pattern worth acting on automatically,
    // rather than waiting for an admin to notice: could be the account
    // owner genuinely forgetting their password often, or persistent
    // guessing attempts — either way, forcing a fresh password is the
    // right response without needing to distinguish which.
    const shouldAutoForceReset = shouldLock && newLockoutCount >= 2 && !user.forcePasswordReset;

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: shouldLock ? 0 : newCount,
        lockedUntil: shouldLock ? new Date(Date.now() + LOCKOUT_DURATION_MS) : user.lockedUntil,
        lockoutCount: newLockoutCount,
        ...(shouldAutoForceReset ? { forcePasswordReset: true } : {}),
      },
    });

    if (shouldAutoForceReset) {
      sendEmail(
        user.email,
        "Your account now requires a password reset",
        `<p>We noticed repeated failed login attempts on your account (this is the ${newLockoutCount}${newLockoutCount === 2 ? "nd" : "th"} time it's been temporarily locked).</p>
         <p>As a precaution, you'll need to reset your password the next time you log in. If this wasn't you attempting to log in, we'd recommend resetting your password soon regardless.</p>`
      ).catch(() => {});
    }

    return null;
  }

  // Correct password — clear any prior failure count.
  if (user.failedLoginCount > 0) {
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0 } });
  }

  if (user.forcePasswordReset) throw new PasswordResetRequired();
  if (!user.emailVerified) throw new EmailNotVerified();

  if (user.twoFactorEnabled) {
    if (!code) throw new TwoFactorRequired();
    // Password already validated at this point, so the per-IP login rate
    // limit upstream doesn't help — a correct-password attacker gets
    // unlimited 6-digit TOTP guesses without this, scoped per-account so it
    // can't be reset by switching IPs.
    const { allowed, retryAfterMs } = await checkRateLimit(`totp:${user.id}`, MAX_TOTP_ATTEMPTS, TOTP_LOCKOUT_WINDOW_MS);
    if (!allowed) throw new AccountLocked(retryAfterMs);
    if (!verifyTotpCode(user.twoFactorSecret!, code)) throw new InvalidTwoFactorCode();
  }

  return { id: user.id, email: user.email, name: user.name, image: user.image, role: user.role, sessionVersion: user.sessionVersion };
}

/**
 * Checks admin login credentials against the completely separate AdminUser
 * table. No email-verification concept here — admin accounts are
 * provisioned directly by a Master Admin, not self-registered.
 */
export async function verifyAdminCredentials(email: string, password: string, code?: string): Promise<VerifiedAdmin | null> {
  const admin = await prisma.adminUser.findUnique({ where: { email: email.toLowerCase() } });
  if (!admin) return null;

  if (admin.suspended) throw new AccountSuspended();

  if (admin.lockedUntil && admin.lockedUntil > new Date()) {
    throw new AccountLocked(admin.lockedUntil.getTime() - Date.now());
  }

  const isValid = await bcrypt.compare(password, admin.passwordHash);

  if (!isValid) {
    const newCount = admin.failedLoginCount + 1;
    const shouldLock = newCount >= MAX_FAILED_ATTEMPTS;

    await prisma.adminUser.update({
      where: { id: admin.id },
      data: {
        failedLoginCount: shouldLock ? 0 : newCount,
        lockedUntil: shouldLock ? new Date(Date.now() + LOCKOUT_DURATION_MS) : admin.lockedUntil,
        lockoutCount: shouldLock ? admin.lockoutCount + 1 : admin.lockoutCount,
      },
    });

    return null;
  }

  // Correct password — clear any prior failure count.
  if (admin.failedLoginCount > 0) {
    await prisma.adminUser.update({ where: { id: admin.id }, data: { failedLoginCount: 0 } });
  }

  if (admin.twoFactorEnabled) {
    if (!code) throw new TwoFactorRequired();
    // Same reasoning as the customer path — admin accounts are the
    // higher-value target, and previously had no attempt limit at all here.
    const { allowed, retryAfterMs } = await checkRateLimit(`totp:${admin.id}`, MAX_TOTP_ATTEMPTS, TOTP_LOCKOUT_WINDOW_MS);
    if (!allowed) throw new AccountLocked(retryAfterMs);
    if (!verifyTotpCode(admin.twoFactorSecret!, code)) throw new InvalidTwoFactorCode();
  }

  return { id: admin.id, email: admin.email, name: admin.name, role: admin.role };
}
