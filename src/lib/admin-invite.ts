import crypto from "crypto";
import { prisma } from "@/lib/prisma";

const INVITE_EXPIRY_DAYS = 7;

/**
 * Generates a new /admin/login invite link for `email`, which must already
 * be an existing AdminUser row — this only unlocks the login FORM for an
 * unrecognized device, it never creates an account. `createdByAdminId` is
 * null only for the one-time migration-seeded batch (see
 * prisma/seed-admin-invites.ts) — every real caller from the app itself
 * passes the inviting admin's own id.
 */
export async function createAdminInvite(email: string, createdByAdminId: string | null): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITE_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
  await prisma.adminInvite.create({ data: { email: email.toLowerCase(), token, createdByAdminId, expiresAt } });
  return { token, expiresAt };
}

/** True if this token exists, hasn't been used, and hasn't expired — used by the /admin/login page gate, before anyone has typed an email/password. */
export async function isValidUnusedInvite(token: string): Promise<boolean> {
  if (!token) return false;
  const invite = await prisma.adminInvite.findUnique({ where: { token } });
  if (!invite || invite.usedAt) return false;
  return invite.expiresAt.getTime() > Date.now();
}

/**
 * Marks the invite used — only ever called after a real login has actually
 * succeeded (see src/auth.ts's admin-credentials authorize()), and only if
 * the invite's email matches the account that just logged in. Prevents
 * someone invited as one admin from redeeming the link to fast-track trust
 * for a completely different admin account they happen to also know the
 * password for. Returns true only if the invite was valid AND matched —
 * callers use this to decide whether to also call trustAdminDevice().
 */
export async function consumeAdminInvite(token: string, email: string): Promise<boolean> {
  if (!token) return false;
  const invite = await prisma.adminInvite.findUnique({ where: { token } });
  if (!invite || invite.usedAt) return false;
  if (invite.expiresAt.getTime() <= Date.now()) return false;
  if (invite.email.toLowerCase() !== email.toLowerCase()) return false;

  // Guards the same "two concurrent uses of one token" race the email
  // idempotency claim in lib/email.ts guards against — only the request
  // that actually flips usedAt from null wins.
  const result = await prisma.adminInvite.updateMany({
    where: { id: invite.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  return result.count === 1;
}
