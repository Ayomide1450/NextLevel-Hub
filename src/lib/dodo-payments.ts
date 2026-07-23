// Direct REST calls to Dodo Payments' API — no SDK installed. Dodo is a
// Merchant of Record (handles tax/compliance across 150+ countries), which
// is specifically why it's the international-payments option alongside
// Paystack (NGN-focused) and NOWPayments (crypto).
const DODO_API = process.env.DODO_PAYMENTS_ENVIRONMENT === "live_mode"
  ? "https://live.dodopayments.com"
  : "https://test.dodopayments.com"; // defaults to test mode until explicitly set to live

export function isDodoConfigured() {
  return Boolean(process.env.DODO_PAYMENTS_API_KEY && process.env.DODO_PREMIUM_PRODUCT_ID);
}

export async function createDodoCheckout({
  email,
  name,
  returnUrl,
}: {
  email: string;
  name: string;
  returnUrl: string;
}): Promise<{ session_id: string; checkout_url: string }> {
  const res = await fetch(`${DODO_API}/checkouts`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.DODO_PAYMENTS_API_KEY}`,
    },
    body: JSON.stringify({
      product_cart: [{ product_id: process.env.DODO_PREMIUM_PRODUCT_ID, quantity: 1 }],
      customer: { email, name },
      return_url: returnUrl,
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Dodo checkout creation failed: ${res.status} ${detail}`);
  }
  return res.json();
}

/**
 * Dodo signs webhooks per the public Standard Webhooks spec (the same one
 * Svix uses) — implemented directly here rather than installing the
 * `standardwebhooks` package this environment can't add. The signed
 * content is `{webhook-id}.{webhook-timestamp}.{raw body}`, HMAC-SHA256'd
 * with the base64-decoded portion of the secret after its "whsec_" prefix.
 */
export async function verifyDodoWebhookSignature(
  rawBody: string,
  webhookId: string | null,
  webhookTimestamp: string | null,
  webhookSignature: string | null
): Promise<boolean> {
  if (!webhookId || !webhookTimestamp || !webhookSignature || !process.env.DODO_WEBHOOK_SECRET) return false;

  const crypto = await import("crypto");
  const secretBytes = Buffer.from(process.env.DODO_WEBHOOK_SECRET.replace(/^whsec_/, ""), "base64");
  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const expectedSignature = crypto.createHmac("sha256", secretBytes).update(signedContent).digest("base64");

  // webhook-signature header can contain multiple space-separated
  // "v1,<sig>" values — match against any of them, not just the first.
  const providedSignatures = webhookSignature.split(" ").map((s) => s.split(",")[1]).filter(Boolean);
  return providedSignatures.includes(expectedSignature);
}
