import { NextResponse } from "next/server";
import { confirmAndGrantPremium } from "@/lib/premium";
import { logError } from "@/lib/error-log";
import { verifyWebhookSignature } from "@/lib/paystack";

// POST /api/payments/webhook — Paystack calls this directly (not the user's
// browser), so this is the authoritative confirmation — it fires even if the
// user closes the tab right after paying, unlike the callback page.
// Configure this URL in the Paystack dashboard: Settings -> API Keys & Webhooks.
export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-paystack-signature");

  if (!verifyWebhookSignature(rawBody, signature, process.env.PAYSTACK_SECRET_KEY)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const event = JSON.parse(rawBody);

  if (event.event === "charge.success") {
    const reference = event.data?.reference;
    if (reference) {
      try {
        await confirmAndGrantPremium(reference);
      } catch (err) {
        console.error("Webhook premium grant error:", err);
        logError("api/payments/webhook", err);
        // Still return 200 — Paystack retries on non-2xx, and we've logged this
        // for manual follow-up rather than risk duplicate-charging via retries.
      }
    }
  }

  return NextResponse.json({ received: true });
}
