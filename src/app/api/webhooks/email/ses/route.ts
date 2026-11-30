import { NextResponse } from "next/server";
import { mapSesNotificationType, recordDeliveryEvent } from "@/lib/email-delivery";
import { verifySnsSignature, type SnsMessage } from "@/lib/sns-verify";
import { logError } from "@/lib/error-log";

/**
 * POST /api/webhooks/email/ses
 *
 * SES delivery/bounce/complaint events, delivered via SNS. Set up as an SES
 * configuration-set event destination publishing to an SNS topic, with this
 * URL as an HTTPS subscriber.
 *
 * SNS has no shared secret — the message signature is the authentication, so
 * every path below runs after verifySnsSignature and nothing is trusted
 * before it.
 */
export async function POST(request: Request) {
  const body = await request.text();

  let message: SnsMessage;
  try {
    message = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const verified = await verifySnsSignature(message);
  if (!verified) {
    console.warn("[ses-webhook] Rejected an SNS message with an invalid signature.");
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  // Confirming the subscription is what activates the topic. Done by fetching
  // the SubscribeURL, which only arrives inside a message we have already
  // verified as genuinely from AWS — and is re-checked against the same
  // host allow-list the certificate URL uses, so a signed-but-hostile
  // SubscribeURL can't turn this into an SSRF either.
  if (message.Type === "SubscriptionConfirmation") {
    const subscribeUrl = message.SubscribeURL;
    if (!subscribeUrl || !isValidSubscribeUrl(subscribeUrl)) {
      return NextResponse.json({ error: "Bad SubscribeURL." }, { status: 400 });
    }
    try {
      await fetch(subscribeUrl);
      console.log("[ses-webhook] Confirmed SNS subscription for", message.TopicArn);
    } catch (err) {
      logError("api/webhooks/email/ses", err);
      return NextResponse.json({ error: "Could not confirm subscription." }, { status: 500 });
    }
    return NextResponse.json({ ok: true, confirmed: true });
  }

  if (message.Type !== "Notification") {
    return NextResponse.json({ ok: true, ignored: message.Type ?? null });
  }

  // The SES event is a JSON document inside the SNS envelope's Message string.
  let event: SesEvent;
  try {
    event = JSON.parse(message.Message ?? "{}");
  } catch {
    return NextResponse.json({ ok: true, ignored: "unparseable SES payload" });
  }

  const status = mapSesNotificationType(event.eventType ?? event.notificationType ?? "");
  // Send, Open, Click, Reject and the rest are deliberately ignored — see
  // DeliveryStatus for why there's no OPENED.
  if (!status) {
    return NextResponse.json({ ok: true, ignored: event.eventType ?? event.notificationType ?? null });
  }

  const providerMessageId = event.mail?.messageId ?? null;
  if (!providerMessageId) return NextResponse.json({ ok: true, ignored: "no messageId" });

  const detail = extractDetail(event);
  const occurredAt = pickTimestamp(event);

  try {
    const result = await recordDeliveryEvent({ providerMessageId, status, detail, occurredAt });
    return NextResponse.json({ ok: true, applied: result.applied });
  } catch (err) {
    console.error("SES delivery webhook error:", err);
    logError("api/webhooks/email/ses", err);
    return NextResponse.json({ error: "Could not record event." }, { status: 500 });
  }
}

/** Same allow-list as the signing certificate, minus the .pem requirement. */
function isValidSubscribeUrl(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return host === "amazonaws.com" || host.endsWith(".amazonaws.com");
}

type SesEvent = {
  // Configuration-set event destinations use `eventType`; the older bounce/
  // complaint topic format uses `notificationType`. Both are in the wild.
  eventType?: string;
  notificationType?: string;
  mail?: { messageId?: string; timestamp?: string };
  bounce?: { bounceType?: string; bounceSubType?: string; timestamp?: string; bouncedRecipients?: { diagnosticCode?: string }[] };
  complaint?: { complaintFeedbackType?: string; timestamp?: string };
  delivery?: { timestamp?: string; smtpResponse?: string };
  deliveryDelay?: { delayType?: string; timestamp?: string };
};

/**
 * The provider's own reason, for a recruiter deciding whether to re-ask for
 * the address or stop trying. A permanent bounce on a typo'd domain and a
 * transient one on a full mailbox demand different actions, and "bounced"
 * alone doesn't distinguish them.
 */
function extractDetail(event: SesEvent): string | null {
  if (event.bounce) {
    const diagnostic = event.bounce.bouncedRecipients?.[0]?.diagnosticCode;
    const kind = [event.bounce.bounceType, event.bounce.bounceSubType].filter(Boolean).join(" / ");
    return [kind, diagnostic].filter(Boolean).join(" — ") || null;
  }
  if (event.complaint) return event.complaint.complaintFeedbackType ?? "Marked as spam";
  if (event.deliveryDelay) return event.deliveryDelay.delayType ?? "Delivery delayed";
  if (event.delivery) return event.delivery.smtpResponse ?? null;
  return null;
}

/** When the provider says it happened, not when this webhook arrived. */
function pickTimestamp(event: SesEvent): Date | null {
  const raw =
    event.delivery?.timestamp ??
    event.bounce?.timestamp ??
    event.complaint?.timestamp ??
    event.deliveryDelay?.timestamp ??
    event.mail?.timestamp;
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
