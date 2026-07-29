import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { createNowPayment, isNowPaymentsConfigured } from "@/lib/nowpayments";
import { PREMIUM_TIERS, PremiumTier } from "@/lib/pricing";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// POST /api/payments/nowpayments/initialize — { tier?: "MONTHLY"|"QUARTERLY"|"YEARLY" }
// Crypto checkout option, alongside Paystack (NGN). Returns a deposit
// address + exact crypto amount for the user to pay, distinct from
// Paystack's hosted-checkout-page pattern.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`payment-init-crypto:${ip}`, 10, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many checkout attempts — please try again later." }, { status: 429 });

  if (!isNowPaymentsConfigured()) {
    return NextResponse.json({ error: "Crypto payments aren't configured yet (missing NOWPAYMENTS_API_KEY)." }, { status: 503 });
  }

  const body = await request.json().catch(() => ({}));
  const tier: PremiumTier = body.tier in PREMIUM_TIERS ? body.tier : "MONTHLY";
  const { priceUsdCents } = PREMIUM_TIERS[tier];

  const reference = `nlh_crypto_${crypto.randomBytes(12).toString("hex")}`;

  await prisma.payment.create({
    data: { userId, provider: "NOWPAYMENTS", reference, amountKobo: priceUsdCents, tier, status: "PENDING" },
  });

  try {
    const payment = await createNowPayment({
      priceUsd: priceUsdCents / 100,
      orderId: reference,
      orderDescription: `NextLevel Hub Premium (${PREMIUM_TIERS[tier].label})`,
      ipnCallbackUrl: `${APP_URL}/api/webhooks/nowpayments`,
    });
    await prisma.payment.update({
      where: { reference },
      data: { providerPaymentId: payment.payment_id },
    });

    return NextResponse.json({
      payAddress: payment.pay_address,
      payAmount: payment.pay_amount,
      payCurrency: payment.pay_currency,
      paymentId: payment.payment_id,
    });
  } catch (err) {
    console.error("NOWPayments initialize error:", err);
    logError("api/payments/nowpayments/initialize", err);
    return NextResponse.json({ error: "Couldn't start crypto checkout. Please try again." }, { status: 502 });
  }
}
