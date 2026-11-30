import { NextResponse } from "next/server";
import { mapResendEvent, recordDeliveryEvent, verifySvixSignature } from "@/lib/email-delivery";
import { logError } from "@/lib/error-log";

/**
 * POST /api/webhooks/email/resend
 *
 * Resend's delivery webhooks, signed with Svix. Configure the endpoint in the
 * Resend dashboard and put the signing secret in RESEND_WEBHOOK_SECRET.
 *
 * Returns 200 on anything it can't act on (unknown event type, unknown
 * message id) and only non-200 on a signature failure or a real server
 * error: a provider retries non-2xx responses with backoff, so answering
 * "I don't care about email.sent" with a 400 earns the same event every few
 * minutes for a day.
 */
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  // No secret means no verification is possible, and an unverified endpoint
  // lets anyone mark any email as bounced — which is worse than having no
  // delivery data at all, because a recruiter would stop chasing a candidate
  // who actually received everything. Closed rather than open by default.
  if (!secret) {
    return NextResponse.json({ error: "Webhook not configured." }, { status: 503 });
  }

  // Read as text, not json: the signature is over the exact bytes, so
  // re-serializing a parsed object would change them and never verify.
  const body = await request.text();

  const verified = verifySvixSignature({
    secret,
    id: request.headers.get("svix-id"),
    timestamp: request.headers.get("svix-timestamp"),
    signature: request.headers.get("svix-signature"),
    body,
  });
  if (!verified) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let payload: { type?: string; created_at?: string; data?: Record<string, unknown> };
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const status = mapResendEvent(payload.type ?? "");
  // email.sent / email.opened / email.clicked all land here and are
  // deliberately ignored — see DeliveryStatus for why there's no OPENED.
  if (!status) return NextResponse.json({ ok: true, ignored: payload.type ?? null });

  const data = payload.data ?? {};
  const providerMessageId = typeof data.email_id === "string" ? data.email_id : null;
  if (!providerMessageId) return NextResponse.json({ ok: true, ignored: "no email_id" });

  // Shape varies by event: a bounce carries a nested { bounce: { message } },
  // a delay carries a plain reason string. Both are optional.
  const bounce = data.bounce as { message?: unknown; subType?: unknown } | undefined;
  const detail =
    (typeof bounce?.message === "string" && bounce.message) ||
    (typeof bounce?.subType === "string" && bounce.subType) ||
    (typeof data.reason === "string" && data.reason) ||
    null;

  const occurredAt = payload.created_at ? new Date(payload.created_at) : null;

  try {
    const result = await recordDeliveryEvent({
      providerMessageId,
      status,
      detail,
      occurredAt: occurredAt && !Number.isNaN(occurredAt.getTime()) ? occurredAt : null,
    });
    return NextResponse.json({ ok: true, applied: result.applied });
  } catch (err) {
    console.error("Resend delivery webhook error:", err);
    logError("api/webhooks/email/resend", err);
    // 500 on purpose here: this one IS worth a retry, unlike an ignored event.
    return NextResponse.json({ error: "Could not record event." }, { status: 500 });
  }
}
