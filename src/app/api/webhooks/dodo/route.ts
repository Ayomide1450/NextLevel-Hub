import { NextResponse } from "next/server";
import { verifyDodoWebhookSignature } from "@/lib/dodo-payments";
import { grantPremiumForReference } from "@/lib/premium";
import { logError } from "@/lib/error-log";

// POST /api/webhooks/dodo — configure this URL in the Dodo Payments
// dashboard under webhook settings.
export async function POST(request: Request) {
  const rawBody = await request.text();
  const webhookId = request.headers.get("webhook-id");
  const webhookTimestamp = request.headers.get("webhook-timestamp");
  const webhookSignature = request.headers.get("webhook-signature");

  if (!(await verifyDodoWebhookSignature(rawBody, webhookId, webhookTimestamp, webhookSignature))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const event = JSON.parse(rawBody);

  if (event.event_type === "payment.completed" || event.event_type === "checkout.session.completed") {
    const reference = event.data?.session_id || event.data?.payment_id;
    if (reference) {
      try {
        await grantPremiumForReference(reference);
      } catch (err) {
        console.error("Dodo webhook premium grant error:", err);
        logError("api/webhooks/dodo", err);
      }
    }
  }

  return NextResponse.json({ received: true });
}
