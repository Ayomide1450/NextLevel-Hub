import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";

/** Thrown when credentials are correct but the account's email isn't verified yet. */
export class EmailNotVerified extends Error {}

export type VerifiedUser = { id: string; email: string; name: string | null; image: string | null; role: string };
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
 * Throws EmailNotVerified for "right credentials, but not verified yet" —
 * that one's fine to be specific about, since you already proved you know
 * the password.
 */
export async function verifyUserCredentials(email: string, password: string): Promise<VerifiedUser | null> {
  const normalizedEmail = email.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

  // TEMPORARY diagnostic logging — remove once the login issue is confirmed fixed.
  // Never logs the password or hash itself, only whether things matched.
  console.log("[login-debug] attempting login for:", normalizedEmail);
  console.log("[login-debug] user found:", !!user);
  console.log("[login-debug] has passwordHash set:", !!user?.passwordHash);

  // No account, or an OAuth-only account with no password set.
  if (!user || !user.passwordHash) return null;

  const isValid = await bcrypt.compare(password, user.passwordHash);
  console.log("[login-debug] bcrypt.compare result:", isValid);
  console.log("[login-debug] emailVerified:", !!user.emailVerified);

  if (!isValid) return null;

  if (!user.emailVerified) throw new EmailNotVerified();

  return { id: user.id, email: user.email, name: user.name, image: user.image, role: user.role };
}

/**
 * Checks admin login credentials against the completely separate AdminUser
 * table. No email-verification concept here — admin accounts are
 * provisioned directly by a Master Admin, not self-registered.
 */
export async function verifyAdminCredentials(email: string, password: string): Promise<VerifiedAdmin | null> {
  const admin = await prisma.adminUser.findUnique({ where: { email: email.toLowerCase() } });
  if (!admin) return null;

  const isValid = await bcrypt.compare(password, admin.passwordHash);
  if (!isValid) return null;

  return { id: admin.id, email: admin.email, name: admin.name, role: admin.role };
}
