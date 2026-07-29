import { prisma } from "@/lib/prisma";
import { verifyTransaction } from "@/lib/paystack";
import { PREMIUM_TIERS, PremiumTier } from "@/lib/pricing";
import { logAuditEvent } from "@/lib/audit-trail";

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

  const user = await prisma.user.findUnique({ where: { id: payment.userId }, select: { premiumUntil: true, email: true } });
  const base = user?.premiumUntil && user.premiumUntil > new Date() ? user.premiumUntil : new Date();
  const newExpiry = new Date(base.getTime() + durationDays * 24 * 60 * 60 * 1000);

  await prisma.$transaction([
    prisma.payment.update({ where: { reference }, data: { status: "SUCCESS", verifiedAt: new Date() } }),
    prisma.user.update({ where: { id: payment.userId }, data: { premiumUntil: newExpiry } }),
  ]);

  // Awaited, not fire-and-forget — payments are the other most dispute-prone
  // action alongside account deletion, worth the durability guarantee. Not
  // passed a Request (this is called from webhooks, the callback page, and
  // the reconciliation cron, which don't share one consistent shape) — the
  // payment reference and provider are already on the Payment row itself if
  // IP/user-agent context is ever needed later.
  await logAuditEvent({
    userId: payment.userId,
    userEmail: user?.email ?? "unknown",
    action: "PAYMENT_COMPLETED",
    details: `${payment.provider} ${tier} — reference ${reference}`,
  });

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
  if (result.status === "success") return grantPremiumForReference(reference);

  // Only failed/abandoned are genuinely terminal — Paystack's non-card
  // channels (bank transfer, USSD) commonly report pending/ongoing/
  // processing/queued at the exact moment the browser redirects back here,
  // and marking those FAILED was unrecoverable: reconcileStalePaymentsForUser
  // (payment-reconcile.ts) only ever re-checks rows still PENDING, so a
  // payment wrongly flipped to FAILED here could never self-heal and was
  // left depending entirely on the webhook arriving.
  if (result.status === "failed" || result.status === "abandoned") {
    await prisma.payment.update({ where: { reference }, data: { status: "FAILED" } });
    return { granted: false, reason: `Payment ${result.status}.` };
  }

  return { granted: false, reason: "Still processing — this can take a few minutes for some payment methods." };
}
