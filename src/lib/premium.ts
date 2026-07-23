import { prisma } from "@/lib/prisma";
import { verifyTransaction, PREMIUM_DURATION_DAYS } from "@/lib/paystack";

/**
 * Marks a Payment row SUCCESS and extends the user's premiumUntil.
 * Idempotent: calling this twice for an already-SUCCESS payment is a no-op.
 * Shared by all three payment providers — each provider verifies the
 * payment is genuinely successful in its own way first, then calls this
 * for the actual premium-granting logic, so that math only lives once.
 */
export async function grantPremiumForReference(reference: string): Promise<{ granted: boolean; reason?: string }> {
  const payment = await prisma.payment.findUnique({ where: { reference } });
  if (!payment) return { granted: false, reason: "Unknown payment reference." };
  if (payment.status === "SUCCESS") return { granted: true }; // already processed — no-op

  const user = await prisma.user.findUnique({ where: { id: payment.userId }, select: { premiumUntil: true } });
  const base = user?.premiumUntil && user.premiumUntil > new Date() ? user.premiumUntil : new Date();
  const newExpiry = new Date(base.getTime() + PREMIUM_DURATION_DAYS * 24 * 60 * 60 * 1000);

  await prisma.$transaction([
    prisma.payment.update({ where: { reference }, data: { status: "SUCCESS", verifiedAt: new Date() } }),
    prisma.user.update({ where: { id: payment.userId }, data: { premiumUntil: newExpiry } }),
  ]);

  return { granted: true };
}

/**
 * Paystack-specific: confirms directly with Paystack (never trust a
 * client-side "it worked") before granting. Called from two places:
 *  - the webhook (authoritative, fires even if the user closes their browser)
 *  - the callback page (best-effort, gives instant UI feedback on return)
 */
export async function confirmAndGrantPremium(reference: string): Promise<{ granted: boolean; reason?: string }> {
  const payment = await prisma.payment.findUnique({ where: { reference } });
  if (!payment) return { granted: false, reason: "Unknown payment reference." };
  if (payment.status === "SUCCESS") return { granted: true };

  const result = await verifyTransaction(reference);
  if (result.status !== "success") {
    await prisma.payment.update({ where: { reference }, data: { status: "FAILED" } });
    return { granted: false, reason: `Payment ${result.status}.` };
  }

  return grantPremiumForReference(reference);
}
