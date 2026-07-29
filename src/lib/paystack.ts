import crypto from "crypto";

// Pure function, no network/DB — easy to unit test directly, and it's the
// one thing standing between "anyone on the internet" and "grant this
// account Premium for free" on the webhook route, so it deserves a real test.
export function verifyWebhookSignature(rawBody: string, signature: string | null, secret: string | undefined): boolean {
  if (!secret || !signature) return false;
  const expected = crypto.createHmac("sha512", secret).update(rawBody).digest("hex");
  // Constant-time comparison — a plain === would leak timing information
  // about how many leading characters matched, which matters for a security check.
  const sigBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (sigBuffer.length !== expectedBuffer.length) return false;
  return crypto.timingSafeEqual(sigBuffer, expectedBuffer);
}

// Pricing lives in src/lib/pricing.ts now (PREMIUM_TIERS) — it was
// duplicated here before, which is exactly how the pricing page, billing
// page, and actual payment route ended up showing three different prices.

// Thin wrapper around Paystack's REST API. Uses plain fetch — no SDK needed,
// Paystack's API is simple enough that a dependency isn't worth it.
// Get test keys (free, no card required) at https://dashboard.paystack.com/#/settings/developer

const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;
const BASE_URL = "https://api.paystack.co";

export function isPaystackConfigured(): boolean {
  return Boolean(PAYSTACK_SECRET_KEY);
}

async function paystackFetch(path: string, options: RequestInit = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const data = await res.json();
  if (!res.ok || !data.status) {
    throw new Error(data.message || `Paystack request failed (${res.status})`);
  }
  return data;
}

type InitializeResult = {
  authorization_url: string;
  access_code: string;
  reference: string;
};

/** Starts a transaction — returns a hosted checkout URL to redirect the user to. */
export async function initializeTransaction(params: {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl: string;
}): Promise<InitializeResult> {
  const data = await paystackFetch("/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({
      email: params.email,
      amount: params.amountKobo,
      reference: params.reference,
      callback_url: params.callbackUrl,
    }),
  });
  return data.data as InitializeResult;
}

type VerifyResult = {
  // Paystack's real status set is wider than the two terminal outcomes
  // callers used to assume — non-card channels (bank transfer, USSD)
  // routinely sit in one of the non-terminal states below while still
  // in-flight. Only "failed"/"abandoned" are genuinely final.
  status: "success" | "failed" | "abandoned" | "pending" | "ongoing" | "processing" | "queued" | "reversed";
  reference: string;
  amount: number;
  paid_at: string | null;
};

/** Confirms a transaction's real status directly with Paystack — never trust the client's word for this. */
export async function verifyTransaction(reference: string): Promise<VerifyResult> {
  const data = await paystackFetch(`/transaction/verify/${encodeURIComponent(reference)}`);
  return data.data as VerifyResult;
}
