import { prisma } from "@/lib/prisma";
import { verifyTransaction, isPaystackConfigured } from "@/lib/paystack";
import { getNowPaymentStatus, isNowPaymentsConfigured } from "@/lib/nowpayments";
import { grantPremiumForReference } from "@/lib/premium";
import { logError } from "@/lib/error-log";
import type { Payment } from "@prisma/client";

// Payments stuck at PENDING for more than this long have almost certainly
// already resolved on the provider's side (Paystack/NOWPayments confirm
// within seconds to a couple of minutes) — the only reason a row is still
// PENDING this long is that BOTH the authoritative webhook and the
// best-effort callback/status-poll page failed to reach us. Re-checking
// directly with the provider is what protects someone who paid but never
// got access — the exact "money was deducted and I'm still asked to pay"
// failure mode this exists to catch.
export const STALE_AFTER_MS = 10 * 60 * 1000;
// Don't keep re-querying payments from a week ago forever — if it hasn't
// resolved by then it's not going to, and provider records age out anyway.
export const GIVE_UP_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

export type ReconcileOutcome = "granted" | "failed" | "still-pending" | "skipped";

/** Re-checks one PENDING payment directly with its provider and grants/fails it accordingly. Never throws — a provider hiccup just means "unresolved for now," not an error to surface. */
export async function reconcileOnePayment(payment: Payment): Promise<ReconcileOutcome> {
  try {
    if (payment.provider === "PAYSTACK" && isPaystackConfigured()) {
      const result = await verifyTransaction(payment.reference);
      if (result.status === "success") {
        await grantPremiumForReference(payment.reference);
        return "granted";
      }
      if (result.status === "failed" || result.status === "abandoned") {
        await prisma.payment.update({ where: { reference: payment.reference }, data: { status: "FAILED" } });
        return "failed";
      }
      return "still-pending";
    }

    if (payment.provider === "NOWPAYMENTS" && isNowPaymentsConfigured()) {
      // Must use their own payment_id, not our `reference` (sent to them as
      // order_id) — the two are different identifiers. Rows created before
      // providerPaymentId was tracked have no way to self-heal here and stay
      // dependent on the webhook.
      if (!payment.providerPaymentId) return "skipped";
      const status = await getNowPaymentStatus(payment.providerPaymentId);
      if (status.payment_status === "finished") {
        await grantPremiumForReference(payment.reference);
        return "granted";
      }
      if (["failed", "expired", "refunded"].includes(status.payment_status)) {
        await prisma.payment.update({ where: { reference: payment.reference }, data: { status: "FAILED" } });
        return "failed";
      }
      return "still-pending";
    }

    // Provider not recognized, or configured — leave it as PENDING rather
    // than guess at an unverified API shape.
    return "skipped";
  } catch (err) {
    // Paystack's "Transaction reference not found" means this reference
    // was never a real transaction on the API key's side (test-mode
    // checkout against a live key, or a reference that was never actually
    // sent to Paystack) — that's permanent, not transient, and retrying it
    // on every page load for up to GIVE_UP_AFTER_MS just spams error
    // logs/alert emails for a payment that will never resolve. Any other
    // error (network blip, Paystack outage) stays "still-pending" to retry.
    const message = err instanceof Error ? err.message : String(err);
    if (payment.provider === "PAYSTACK" && /transaction reference not found/i.test(message)) {
      await prisma.payment.update({ where: { reference: payment.reference }, data: { status: "FAILED" } });
      return "failed";
    }
    console.error(`Payment reconciliation failed for ${payment.reference}:`, err);
    logError("payment-reconcile", err);
    return "still-pending";
  }
}

/**
 * Opportunistic, cron-independent safety net: reconciles this user's own
 * stale PENDING payments right when they load a page that cares about their
 * premium status (see /app/upgrade). Vercel's Hobby plan only allows a cron
 * to run once a day, which would otherwise mean up to 24 hours between
 * someone paying and their access actually unlocking if the webhook and the
 * callback page both missed it — this closes that gap for anyone who simply
 * revisits the app, without needing a paid Vercel plan for frequent cron.
 */
export async function reconcileStalePaymentsForUser(userId: string): Promise<void> {
  const stalePending = await prisma.payment.findMany({
    where: {
      userId,
      status: "PENDING",
      createdAt: { lt: new Date(Date.now() - STALE_AFTER_MS), gt: new Date(Date.now() - GIVE_UP_AFTER_MS) },
    },
  });

  for (const payment of stalePending) {
    await reconcileOnePayment(payment);
  }
}
