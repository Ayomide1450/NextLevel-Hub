// Direct REST calls to NOWPayments' API — no SDK installed, confirmed
// current shape as of their docs: POST /v1/payment with x-api-key header.
// Crypto-specific payment option, alongside Paystack (NGN).
const NOWPAYMENTS_API = "https://api.nowpayments.io/v1";

export function isNowPaymentsConfigured() {
  return Boolean(process.env.NOWPAYMENTS_API_KEY);
}

export async function getNowPaymentStatus(paymentId: string): Promise<{ payment_status: string }> {
  const res = await fetch(`${NOWPAYMENTS_API}/payment/${paymentId}`, {
    headers: { "x-api-key": process.env.NOWPAYMENTS_API_KEY! },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`NOWPayments status check failed: ${res.status}`);
  return res.json();
}

export async function createNowPayment({
  priceUsd,
  orderId,
  orderDescription,
  ipnCallbackUrl,
}: {
  priceUsd: number;
  orderId: string;
  orderDescription: string;
  ipnCallbackUrl: string;
}): Promise<{ payment_id: string; pay_address: string; pay_amount: number; pay_currency: string; invoice_url?: string }> {
  const res = await fetch(`${NOWPAYMENTS_API}/payment`, {
    method: "POST",
    headers: {
      "x-api-key": process.env.NOWPAYMENTS_API_KEY!,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      price_amount: priceUsd,
      price_currency: "usd",
      pay_currency: "btc", // default coin — could be made user-selectable via NOWPayments' "GET available currencies" endpoint later
      order_id: orderId,
      order_description: orderDescription,
      ipn_callback_url: ipnCallbackUrl,
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`NOWPayments create payment failed: ${res.status} ${detail}`);
  }
  return res.json();
}

/**
 * Verifies an IPN (webhook) callback is genuinely from NOWPayments —
 * they sign the payload with HMAC-SHA512 using your IPN secret, sent in
 * the x-nowpayments-sig header. Without this check, anyone could POST a
 * fake "finished" status to your webhook and get free premium access.
 */
export async function verifyNowPaymentsSignature(rawBody: string, signatureHeader: string | null): Promise<boolean> {
  if (!signatureHeader || !process.env.NOWPAYMENTS_IPN_SECRET) return false;
  const crypto = await import("crypto");
  // NOWPayments signs the JSON with keys sorted alphabetically — the raw
  // body as received must be re-sorted the same way before hashing, not
  // hashed as-received, or every signature check will fail.
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return false; // malformed body can't be a genuine signed IPN
  }
  const sortedBody = JSON.stringify(parsed, Object.keys(parsed as Record<string, unknown>).sort());
  const expected = crypto.createHmac("sha512", process.env.NOWPAYMENTS_IPN_SECRET).update(sortedBody).digest("hex");
  // Constant-time comparison, matching verifyWebhookSignature in
  // paystack.ts — a plain === leaks timing information about how many
  // leading characters matched, which matters for a webhook that grants
  // premium access on success.
  const sigBuffer = Buffer.from(signatureHeader);
  const expectedBuffer = Buffer.from(expected);
  if (sigBuffer.length !== expectedBuffer.length) return false;
  return crypto.timingSafeEqual(sigBuffer, expectedBuffer);
}
