import { NextResponse } from "next/server";
import { verifyNowPaymentsSignature } from "@/lib/nowpayments";
import { grantPremiumForReference } from "@/lib/premium";
import { logError } from "@/lib/error-log";

// POST /api/webhooks/nowpayments — NOWPayments' IPN callback. Configure
// this URL in your NOWPayments dashboard under IPN settings.
export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-nowpayments-sig");

  if (!(await verifyNowPaymentsSignature(rawBody, signature))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const event = JSON.parse(rawBody);

  // "finished" is NOWPayments' terminal success state — "confirming" and
  // "confirmed" are still in-progress and shouldn't grant premium yet.
  if (event.payment_status === "finished" && event.order_id) {
    try {
      await grantPremiumForReference(event.order_id);
    } catch (err) {
      console.error("NOWPayments webhook premium grant error:", err);
      logError("api/webhooks/nowpayments", err);
    }
  }

  return NextResponse.json({ received: true });
}
