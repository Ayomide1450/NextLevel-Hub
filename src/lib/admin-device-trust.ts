import crypto from "crypto";
import { prisma } from "@/lib/prisma";

// Same 60-day window as the customer-side TrustedDevice — see
// src/lib/device-trust.ts. Kept as a separate constant (not imported from
// there) since these are conceptually independent policies that happen to
// share a number today, not a shared value that must always move together.
const TRUST_DURATION_MS = 60 * 24 * 60 * 60 * 1000;

/** True if this exact (adminUserId, fingerprint) pair has a non-expired trust record. */
export async function isAdminDeviceTrusted(adminUserId: string, fingerprint: string): Promise<boolean> {
  const device = await prisma.adminTrustedDevice.findUnique({
    where: { adminUserId_fingerprint: { adminUserId, fingerprint } },
  });
  if (!device) return false;
  return Date.now() - device.lastUsedAt.getTime() < TRUST_DURATION_MS;
}

/** True if ANY admin has ever trusted this exact device/browser (fingerprint) — used by the /admin/login page gate, which doesn't know *which* admin is visiting until they submit the form. */
export async function isAnyAdminDeviceTrusted(fingerprint: string): Promise<boolean> {
  const device = await prisma.adminTrustedDevice.findFirst({
    where: { fingerprint, lastUsedAt: { gte: new Date(Date.now() - TRUST_DURATION_MS) } },
    select: { id: true },
  });
  return device !== null;
}

/** Records or refreshes trust for this (adminUserId, fingerprint) pair — called once a real login actually succeeds, never before. */
export async function trustAdminDevice(adminUserId: string, fingerprint: string, meta?: { ip?: string; userAgent?: string }): Promise<void> {
  await prisma.adminTrustedDevice.upsert({
    where: { adminUserId_fingerprint: { adminUserId, fingerprint } },
    create: { adminUserId, fingerprint, lastIp: meta?.ip, userAgent: meta?.userAgent },
    update: { lastUsedAt: new Date(), lastIp: meta?.ip, userAgent: meta?.userAgent },
  });
}

/**
 * Fallback fingerprint for the rare case the device-id cookie is missing —
 * same reasoning and shape as device-trust.ts's computeFingerprint, kept
 * separate rather than imported since it's trivial and this file otherwise
 * has zero dependency on the customer-side module.
 */
export function computeAdminFingerprint(ip: string, userAgent: string): string {
  return crypto.createHash("sha256").update(`admin::${ip}::${userAgent}`).digest("hex");
}
