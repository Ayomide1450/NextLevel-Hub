import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyTransaction, isPaystackConfigured } from "@/lib/paystack";
import { getNowPaymentStatus, isNowPaymentsConfigured } from "@/lib/nowpayments";
import { grantPremiumForReference } from "@/lib/premium";
import { logError } from "@/lib/error-log";

// Payments stuck at PENDING for more than this long have almost certainly
// already resolved on the provider's side (Paystack/NOWPayments confirm
// within seconds to a couple of minutes) — the only reason a row is still
// PENDING this long is that BOTH the authoritative webhook and the
// best-effort callback/status-poll page failed to reach us (misconfigured
// webhook URL, a transient outage, the user closing their browser before
// either ran). Re-checking directly with the provider here is what actually
// protects someone who paid but never got access — the exact "money was
// deducted and I'm still asked to pay" failure mode this job exists to catch.
const STALE_AFTER_MS = 10 * 60 * 1000;
// Don't keep re-querying payments from a week ago forever — if it hasn't
// resolved by then it's not going to, and provider records age out anyway.
const GIVE_UP_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

// GET /api/cron/reconcile-payments — triggered by Vercel Cron (see
// vercel.json). Protected by CRON_SECRET, same pattern as the other cron routes.
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const stalePending = await prisma.payment.findMany({
    where: {
      status: "PENDING",
      createdAt: { lt: new Date(Date.now() - STALE_AFTER_MS), gt: new Date(Date.now() - GIVE_UP_AFTER_MS) },
    },
  });

  let granted = 0;
  let failed = 0;
  let stillPending = 0;
  let skipped = 0;

  for (const payment of stalePending) {
    try {
      if (payment.provider === "PAYSTACK" && isPaystackConfigured()) {
        const result = await verifyTransaction(payment.reference);
        if (result.status === "success") {
          await grantPremiumForReference(payment.reference);
          granted++;
        } else if (result.status === "failed" || result.status === "abandoned") {
          await prisma.payment.update({ where: { reference: payment.reference }, data: { status: "FAILED" } });
          failed++;
        } else {
          stillPending++;
        }
      } else if (payment.provider === "NOWPAYMENTS" && isNowPaymentsConfigured()) {
        const status = await getNowPaymentStatus(payment.reference);
        if (status.payment_status === "finished") {
          await grantPremiumForReference(payment.reference);
          granted++;
        } else if (["failed", "expired", "refunded"].includes(status.payment_status)) {
          await prisma.payment.update({ where: { reference: payment.reference }, data: { status: "FAILED" } });
          failed++;
        } else {
          stillPending++;
        }
      } else {
        // Dodo doesn't have a confirmed status-lookup endpoint wired up yet
        // (its webhook is the only integration point so far) — leave it as
        // PENDING rather than guess at an unverified API shape. Also covers
        // a provider whose API key isn't configured in this environment.
        skipped++;
      }
    } catch (err) {
      // A provider hiccup here just means "try again next run" — never let
      // one failed lookup take down the whole reconciliation pass, and
      // never mark a payment FAILED just because we couldn't reach the
      // provider to check.
      console.error(`Payment reconciliation failed for ${payment.reference}:`, err);
      logError("cron/reconcile-payments", err);
      stillPending++;
    }
  }

  return NextResponse.json({ checked: stalePending.length, granted, failed, stillPending, skipped });
}
