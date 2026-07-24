import { prisma } from "@/lib/prisma";
import { verifyTransaction } from "@/lib/paystack";
import { PREMIUM_TIERS, PremiumTier } from "@/lib/pricing";

/**
 * Marks a Payment row SUCCESS and extends the user's premiumUntil by
 * however many days that payment's specific tier (monthly/quarterly/yearly)
 * is worth — reads the duration from the Payment row itself, since a
 * fixed 30-day grant regardless of what was actually purchased would
 * shortchange anyone who paid for quarterly or yearly.
 * Idempotent: calling this twice for an already-SUCCESS payment is a no-op.
 * Shared by all payment providers — each verifies success its own way
 * first, then calls this for the actual premium-granting logic.
 */
export async function grantPremiumForReference(reference: string): Promise<{ granted: boolean; reason?: string }> {
  const payment = await prisma.payment.findUnique({ where: { reference } });
  if (!payment) return { granted: false, reason: "Unknown payment reference." };
  if (payment.status === "SUCCESS") return { granted: true }; // already processed — no-op

  const tier = (payment.tier as PremiumTier) in PREMIUM_TIERS ? (payment.tier as PremiumTier) : "MONTHLY";
  const durationDays = PREMIUM_TIERS[tier].durationDays;

  const user = await prisma.user.findUnique({ where: { id: payment.userId }, select: { premiumUntil: true } });
  const base = user?.premiumUntil && user.premiumUntil > new Date() ? user.premiumUntil : new Date();
  const newExpiry = new Date(base.getTime() + durationDays * 24 * 60 * 60 * 1000);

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
