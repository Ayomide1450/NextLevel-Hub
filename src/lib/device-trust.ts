import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";

const TRUST_DURATION_MS = 60 * 24 * 60 * 60 * 1000; // 60 days
const CODE_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes

const DEVICE_COOKIE = "nlh_device_id";

/**
 * Reads the stable device-id cookie that middleware.ts assigns on every
 * visit. This is the primary device identifier now — a random value that
 * persists in the browser regardless of IP/network changes, unlike the
 * IP-based fingerprint this replaced (which could change between two
 * requests from the same device on Vercel's edge network and once caused a
 * real lockout).
 */
export function getDeviceIdFromCookieHeader(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${DEVICE_COOKIE}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Fallback fingerprint for the rare case the device-id cookie is somehow
 * missing (e.g. a client blocking cookies entirely). Kept only as a safety
 * net, not the primary mechanism — see getDeviceIdFromCookieHeader above.
 */
export function computeFingerprint(ip: string, userAgent: string): string {
  return crypto.createHash("sha256").update(`${ip}::${userAgent}`).digest("hex");
}

/** True if this exact (userId, fingerprint) pair has a non-expired trust record. */
export async function isDeviceTrusted(userId: string, fingerprint: string): Promise<boolean> {
  const device = await prisma.trustedDevice.findUnique({
    where: { userId_fingerprint: { userId, fingerprint } },
  });
  if (!device) return false;
  return Date.now() - device.lastUsedAt.getTime() < TRUST_DURATION_MS;
}

/** Marks a device trusted (or refreshes its lastUsedAt if already trusted). */
export async function trustDevice(userId: string, fingerprint: string): Promise<void> {
  await prisma.trustedDevice.upsert({
    where: { userId_fingerprint: { userId, fingerprint } },
    update: { lastUsedAt: new Date() },
    create: { userId, fingerprint },
  });
}

/** Generates and emails a fresh 6-digit code for this (userId, fingerprint), replacing any previous pending one. */
export async function sendDeviceVerificationCode(userId: string, fingerprint: string, email: string): Promise<void> {
  const code = String(crypto.randomInt(100000, 999999));

  await prisma.loginVerificationCode.upsert({
    where: { userId_fingerprint: { userId, fingerprint } },
    update: { code, expiresAt: new Date(Date.now() + CODE_EXPIRY_MS) },
    create: { userId, fingerprint, code, expiresAt: new Date(Date.now() + CODE_EXPIRY_MS) },
  });

  await sendEmail(
    email,
    "Confirm it's you — new sign-in detected",
    `<p>We noticed a login attempt from a device/browser we don't recognize.</p>
     <p>Your verification code is: <strong style="font-size:20px;">${code}</strong></p>
     <p>This code expires in 15 minutes. If this wasn't you, change your password immediately.</p>`
  );
}

/** Checks a submitted code against the pending challenge for this (userId, fingerprint). Consumes it either way. */
export async function verifyDeviceCode(userId: string, fingerprint: string, submittedCode: string): Promise<boolean> {
  const pending = await prisma.loginVerificationCode.findUnique({
    where: { userId_fingerprint: { userId, fingerprint } },
  });
  if (!pending) return false;

  const isValid = pending.code === submittedCode && pending.expiresAt > new Date();

  // Consume it either way — a wrong guess shouldn't get unlimited retries against the same code.
  await prisma.loginVerificationCode.delete({ where: { userId_fingerprint: { userId, fingerprint } } }).catch(() => {});

  return isValid;
}
