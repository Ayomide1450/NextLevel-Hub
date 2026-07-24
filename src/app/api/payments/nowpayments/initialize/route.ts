import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { createNowPayment, isNowPaymentsConfigured } from "@/lib/nowpayments";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";
const PREMIUM_PRICE_USD = 5; // keep in sync with the Paystack premium price — consider centralizing if a second USD-based provider is ever added

// POST /api/payments/nowpayments/initialize — crypto checkout option.
// Returns a deposit address + exact crypto amount for the user to pay,
// distinct from Paystack's hosted-checkout-page pattern.
export async function POST() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!isNowPaymentsConfigured()) {
    return NextResponse.json({ error: "Crypto payments aren't configured yet (missing NOWPAYMENTS_API_KEY)." }, { status: 503 });
  }

  const reference = `nlh_crypto_${crypto.randomBytes(12).toString("hex")}`;

  await prisma.payment.create({
    data: { userId, provider: "NOWPAYMENTS", reference, amountKobo: PREMIUM_PRICE_USD * 100, status: "PENDING" },
  });

  try {
    const payment = await createNowPayment({
      priceUsd: PREMIUM_PRICE_USD,
      orderId: reference,
      orderDescription: "NextLevel Hub Premium",
      ipnCallbackUrl: `${APP_URL}/api/webhooks/nowpayments`,
    });
    return NextResponse.json({
      payAddress: payment.pay_address,
      payAmount: payment.pay_amount,
      payCurrency: payment.pay_currency,
      paymentId: payment.payment_id,
    });
  } catch (err) {
    console.error("NOWPayments initialize error:", err);
    return NextResponse.json({ error: "Couldn't start crypto checkout. Please try again." }, { status: 502 });
  }
}
