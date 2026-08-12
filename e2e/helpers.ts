import crypto from "crypto";
import { PrismaClient } from "@prisma/client";

// Separate PrismaClient instance from the app's own singleton (src/lib/prisma.ts)
// — this file runs in the Playwright test process, not the Next.js server
// process, so it needs its own connection rather than importing app code.
export const prisma = new PrismaClient();

export function uniqueEmail(label: string): string {
  return `e2e-${label}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}@example.com`;
}

export const TEST_PASSWORD = "TestPassw0rd!23";

/** Reads the emailed 6-digit verification code straight from the DB — the standard way to test an email-gated flow without a real inbox. */
export async function getEmailVerificationCode(email: string): Promise<string> {
  const record = await prisma.verificationToken.findFirst({
    where: { identifier: email },
    orderBy: { expires: "desc" },
  });
  if (!record?.code) throw new Error(`No verification code found for ${email}`);
  return record.code;
}

/** Reads the emailed 6-digit new-device login code for a user — same reasoning as getEmailVerificationCode. */
export async function getDeviceLoginCode(userId: string): Promise<string> {
  const record = await prisma.loginVerificationCode.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  if (!record?.code) throw new Error(`No device login code found for user ${userId}`);
  return record.code;
}

/** Builds a validly-signed Paystack webhook payload for a given reference — exercises the real signature-verification + premium-grant code path without needing Paystack's actual API. */
export function buildSignedPaystackWebhook(reference: string): { body: string; signature: string } {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) throw new Error("PAYSTACK_SECRET_KEY must be set in the environment running the e2e suite to sign a test webhook payload.");
  const body = JSON.stringify({ event: "charge.success", data: { reference } });
  const signature = crypto.createHmac("sha512", secret).update(body).digest("hex");
  return { body, signature };
}

/** Deletes a test user and everything cascaded from it (Profile, Application, Payment, etc. all have onDelete: Cascade). */
export async function deleteTestUser(email: string): Promise<void> {
  await prisma.user.deleteMany({ where: { email } });
}

export async function deleteTestOpportunity(id: string): Promise<void> {
  await prisma.opportunity.deleteMany({ where: { id } });
}

/** AdminUser has no cascading relations of its own (see schema.prisma's comment on why ChannelMessage etc. reference admins by plain string, not FK) — a plain delete is enough. */
export async function deleteTestAdmin(email: string): Promise<void> {
  await prisma.adminUser.deleteMany({ where: { email } });
}
