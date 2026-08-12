import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/html-escape";

// Both trustDevice() and sendDeviceVerificationCode() below upsert a row
// whose `create` branch has a foreign key on userId, immediately after the
// caller already confirmed that same user exists (a fresh findUnique in
// verifyUserCredentials). This has been observed to occasionally throw a
// P2003 foreign-key violation anyway — reproduced-for real via logs, but NOT
// reproducible on demand via a direct script (same-connection and
// separate-process repro attempts both succeeded every time), pointing at a
// transient Supabase/PgBouncer pooling hiccup under real concurrent load
// rather than a stale/wrong userId in the app code itself. Since Postgres
// itself guarantees read-your-writes consistency once a transaction commits,
// there's nothing sequencing-related to fix here — a short retry is the
// honest, defensible mitigation for a transient infra blip, not a root-cause
// fix for a bug that isn't in this code.
async function upsertWithFkRetry<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return write();
    }
    throw err;
  }
}

const TRUST_DURATION_MS = 60 * 24 * 60 * 60 * 1000; // 60 days
const CODE_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 1 minute between resends for the same device
const MAX_CODE_ATTEMPTS = 5;

const DEVICE_COOKIE = "nlh_device_id";

/**
 * Reads the stable device-id cookie that proxy.ts assigns on every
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

/** Marks a device trusted (or refreshes its lastUsedAt if already trusted). Records IP/user-agent so the Settings "trusted devices" list has something meaningful to show. */
export async function trustDevice(userId: string, fingerprint: string, meta?: { ip?: string; userAgent?: string }): Promise<void> {
  await upsertWithFkRetry(() =>
    prisma.trustedDevice.upsert({
      where: { userId_fingerprint: { userId, fingerprint } },
      update: { lastUsedAt: new Date(), ...(meta?.ip ? { lastIp: meta.ip } : {}), ...(meta?.userAgent ? { userAgent: meta.userAgent } : {}) },
      create: { userId, fingerprint, lastIp: meta?.ip, userAgent: meta?.userAgent },
    })
  );
}

/**
 * Sent once, right when a brand-new device finishes verification and is
 * trusted for the first time — distinct from sendDeviceVerificationCode
 * (which fires BEFORE access is granted, asking "is this you?"). This is
 * the after-the-fact "a new device just signed in" notice, so a user who
 * wasn't the one signing in still finds out even if they never saw (or
 * ignored) the verification-code email — e.g. if an attacker somehow got
 * hold of that code. Never blocks or fails the login it's attached to.
 */
export async function sendNewDeviceLoginNotice(email: string, meta: { ip?: string; userAgent?: string; country?: string }): Promise<void> {
  const when = new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
  // country comes from a geo-IP lookup off getClientIp() (Cloudflare's
  // cf-connecting-ip when present, x-forwarded-for otherwise — see that
  // function's own comment), userAgent is the raw request header. userAgent
  // is fully attacker-controlled; the IP is authoritative when traffic
  // actually passes through Cloudflare, but this is a security notice, not
  // an access-control decision, so still escaped/treated as untrusted below.
  const location = escapeHtml([meta.country, meta.ip].filter(Boolean).join(" · ") || "Unknown location");
  const safeUserAgent = escapeHtml(meta.userAgent || "Unknown");
  await sendEmail(
    email,
    "New device signed in to your account",
    `<p>A new device just signed in to your NextLevel Hub account and passed verification.</p>
     <ul>
       <li><strong>When:</strong> ${when} UTC</li>
       <li><strong>Location:</strong> ${location}</li>
       <li><strong>Browser/device:</strong> ${safeUserAgent}</li>
     </ul>
     <p>You can review and remove any device you don't recognize from Settings → Trusted devices. If this wasn't you, change your password immediately and use "Log out everywhere."</p>`
  ).catch((err) => console.error("Failed to send new-device login notice:", err)); // a notification failing must never block the login it's attached to
}

/**
 * Generates and emails a fresh 6-digit code for this (userId, fingerprint),
 * replacing any previous pending one. Enforces a 60s cooldown between sends
 * for the same device — returns false (and sends nothing) if called again
 * too soon, so a resend button can't be spammed to flood someone's inbox.
 */
export async function sendDeviceVerificationCode(userId: string, fingerprint: string, email: string): Promise<boolean> {
  const existing = await prisma.loginVerificationCode.findUnique({ where: { userId_fingerprint: { userId, fingerprint } } });
  if (existing && Date.now() - existing.createdAt.getTime() < RESEND_COOLDOWN_MS) {
    return false;
  }

  const code = String(crypto.randomInt(100000, 999999));

  await upsertWithFkRetry(() =>
    prisma.loginVerificationCode.upsert({
      where: { userId_fingerprint: { userId, fingerprint } },
      update: { code, attempts: 0, expiresAt: new Date(Date.now() + CODE_EXPIRY_MS), createdAt: new Date() },
      create: { userId, fingerprint, code, expiresAt: new Date(Date.now() + CODE_EXPIRY_MS) },
    })
  );

  await sendEmail(
    email,
    "Confirm it's you — new sign-in detected",
    `<p>We noticed a login attempt from a device/browser we don't recognize.</p>
     <p>Your verification code is: <strong style="font-size:20px;">${code}</strong></p>
     <p>This code expires in 15 minutes. If this wasn't you, change your password immediately.</p>`
  );
  return true;
}

/**
 * Checks a submitted code against the pending challenge for this
 * (userId, fingerprint). Allows up to MAX_CODE_ATTEMPTS wrong guesses
 * (a typo shouldn't force a full resend) before invalidating the code
 * outright and requiring a fresh one.
 */
export async function verifyDeviceCode(userId: string, fingerprint: string, submittedCode: string): Promise<boolean> {
  const pending = await prisma.loginVerificationCode.findUnique({
    where: { userId_fingerprint: { userId, fingerprint } },
  });
  if (!pending) return false;

  if (pending.expiresAt < new Date() || pending.attempts >= MAX_CODE_ATTEMPTS) {
    await prisma.loginVerificationCode.delete({ where: { userId_fingerprint: { userId, fingerprint } } }).catch(() => {});
    return false;
  }

  const isValid = pending.code === submittedCode;

  if (isValid) {
    await prisma.loginVerificationCode.delete({ where: { userId_fingerprint: { userId, fingerprint } } }).catch(() => {});
  } else {
    const attempts = pending.attempts + 1;
    if (attempts >= MAX_CODE_ATTEMPTS) {
      await prisma.loginVerificationCode.delete({ where: { userId_fingerprint: { userId, fingerprint } } }).catch(() => {});
    } else {
      await prisma.loginVerificationCode.update({ where: { userId_fingerprint: { userId, fingerprint } }, data: { attempts } });
    }
  }

  return isValid;
}

/** For Settings → Trusted devices — newest-active first. */
export async function listTrustedDevices(userId: string) {
  return prisma.trustedDevice.findMany({
    where: { userId },
    orderBy: { lastUsedAt: "desc" },
  });
}

/**
 * Revokes trust for one device. This does NOT kill an already-issued JWT
 * session on that device (sessions are stateless and not tracked per
 * device — see CLAUDE.md on sessionVersion) — it means that device will
 * need to pass email verification again the next time it's used. For an
 * immediate kill-switch on a device you don't recognize, pair this with
 * "Log out everywhere" (bumps sessionVersion, invalidating every active
 * session on every device right now).
 */
export async function removeTrustedDevice(userId: string, deviceId: string): Promise<boolean> {
  const result = await prisma.trustedDevice.deleteMany({ where: { id: deviceId, userId } });
  return result.count > 0;
}
