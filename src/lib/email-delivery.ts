import { createHmac, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma";

// What actually happened to an email after we handed it to a provider.
//
// EmailLog.status already recorded whether the send API call was accepted,
// and that was all the app knew. It cannot answer the question a recruiter
// actually asks — "did the candidate get it?" — because an accepted send to a
// typo'd address is a successful API call and a message that reaches nobody.
//
// Four states, no more:
//   DELIVERED  — the receiving server accepted it. The strongest signal
//                available without a tracking pixel.
//   BOUNCED    — it will never arrive. Usually a wrong address.
//   COMPLAINED — delivered, then marked as spam. Matters because it's the
//                thing that degrades the sending domain for everyone else.
//   DEFERRED   — temporarily delayed, still trying. Not a failure yet.
//
// There is deliberately no OPENED. It requires a tracking pixel, a large
// share of clients block images by default, and the resulting "not opened"
// would be wrong often enough to make a recruiter chase people who had
// already read the email. A privacy cost for a signal we'd have to caveat
// into uselessness.
export type DeliveryStatus = "DELIVERED" | "BOUNCED" | "COMPLAINED" | "DEFERRED";

// Each provider emits its own vocabulary; both funnel into the four above.
// Anything unmapped is ignored rather than stored — an unrecognized event
// writing an unrecognized status would surface as mystery text in the UI.
const RESEND_EVENTS: Record<string, DeliveryStatus> = {
  "email.delivered": "DELIVERED",
  "email.bounced": "BOUNCED",
  "email.complained": "COMPLAINED",
  "email.delivery_delayed": "DEFERRED",
};

const SES_EVENTS: Record<string, DeliveryStatus> = {
  Delivery: "DELIVERED",
  Bounce: "BOUNCED",
  Complaint: "COMPLAINED",
  DeliveryDelay: "DEFERRED",
};

export function mapResendEvent(type: string): DeliveryStatus | null {
  return RESEND_EVENTS[type] ?? null;
}

export function mapSesNotificationType(type: string): DeliveryStatus | null {
  return SES_EVENTS[type] ?? null;
}

// Ranked so a late-arriving webhook can't downgrade what we already know.
// Providers deliver out of order routinely: a DeliveryDelay emitted at T+1
// can land after the Delivery emitted at T+5, and applying it blindly would
// turn a confirmed delivery back into "delayed". Only a strictly higher rank
// overwrites.
//
// COMPLAINED outranks DELIVERED because it happens after it and is the more
// important fact. BOUNCED and COMPLAINED are both terminal; a bounce after a
// complaint is not a real sequence, so their order between themselves is
// arbitrary and never exercised.
const RANK: Record<DeliveryStatus, number> = {
  DEFERRED: 1,
  DELIVERED: 2,
  BOUNCED: 3,
  COMPLAINED: 4,
};

// Every emailType a company-referred candidate can receive, so the recruiter
// view can ask "did the last thing we sent this person arrive?" without
// knowing which template it was.
//
// Must track the emailType strings passed to `send()` in email.ts. A stage
// email's type is `CANDIDATE_STAGE_<STAGE>`, generated rather than listed, so
// a new stage can't be forgotten here.
const STAGE_EMAIL_TYPES = [
  "SHORTLISTED",
  "ASSESSMENT",
  "FINAL_INTERVIEW",
  "REFERENCE_CHECK",
  "OFFER",
  "ACCEPTED",
  "REJECTED",
].map((stage) => `CANDIDATE_STAGE_${stage}`);

export const CANDIDATE_EMAIL_TYPES = [
  "COMPANY_INTERVIEW_INVITE",
  "INTERVIEW_INVITE_REMINDER",
  "INTERVIEW_RESUME_REMINDER",
  "FINAL_INTERVIEW_INVITE",
  "FINAL_INTERVIEW_BOOKED",
  ...STAGE_EMAIL_TYPES,
];

export type DeliveryEvent = {
  providerMessageId: string;
  status: DeliveryStatus;
  detail?: string | null;
  occurredAt?: Date | null;
};

/**
 * Applies one provider webhook to the EmailLog row it refers to.
 *
 * Unknown message ids are a no-op, not an error: providers retry webhooks,
 * and a webhook for an email sent before this column existed, or for one
 * whose log write failed, is an ordinary occurrence rather than a problem.
 */
export async function recordDeliveryEvent(event: DeliveryEvent): Promise<{ applied: boolean }> {
  if (!event.providerMessageId) return { applied: false };

  const row = await prisma.emailLog.findFirst({
    where: { providerMessageId: event.providerMessageId },
    orderBy: { createdAt: "desc" },
    select: { id: true, deliveryStatus: true },
  });
  if (!row) return { applied: false };

  const existing = row.deliveryStatus as DeliveryStatus | null;
  if (existing && RANK[existing] >= RANK[event.status]) return { applied: false };

  await prisma.emailLog.update({
    where: { id: row.id },
    data: {
      deliveryStatus: event.status,
      deliveryStatusAt: event.occurredAt ?? new Date(),
      // Truncated: a provider's diagnostic code can be a full SMTP
      // conversation, and only the first line is ever read by a human.
      deliveryDetail: event.detail ? event.detail.slice(0, 500) : null,
    },
  });

  return { applied: true };
}

export type DeliveryInfo = {
  /** Null when no webhook has arrived — "not confirmed", NOT "not delivered". */
  status: DeliveryStatus | null;
  statusAt: Date | null;
  detail: string | null;
  /** Whether the send API call itself succeeded. "SENT" | "FAILED" | ... */
  sendStatus: string;
  sentAt: Date | null;
};

/**
 * The latest email of each given type per recipient, keyed `recipient|emailType`.
 *
 * Batched for a whole list in one query rather than per row: the recruiter's
 * invite list renders 25 candidates, and a per-candidate lookup would be 25
 * round-trips for a status badge.
 */
export async function getDeliveryForRecipients(
  recipients: string[],
  emailTypes: string[]
): Promise<Map<string, DeliveryInfo>> {
  const result = new Map<string, DeliveryInfo>();
  if (recipients.length === 0 || emailTypes.length === 0) return result;

  const rows = await prisma.emailLog.findMany({
    where: { recipient: { in: recipients }, emailType: { in: emailTypes } },
    // Oldest first so that writing each row into the map leaves the NEWEST in
    // place — a resent invite's delivery status must win over the original's.
    orderBy: { createdAt: "asc" },
    select: {
      recipient: true,
      emailType: true,
      status: true,
      sentAt: true,
      deliveryStatus: true,
      deliveryStatusAt: true,
      deliveryDetail: true,
    },
  });

  for (const row of rows) {
    result.set(`${row.recipient}|${row.emailType}`, {
      status: (row.deliveryStatus as DeliveryStatus | null) ?? null,
      statusAt: row.deliveryStatusAt,
      detail: row.deliveryDetail,
      sendStatus: row.status,
      sentAt: row.sentAt,
    });
  }

  return result;
}

/**
 * Picks the one delivery record worth showing for a candidate out of several
 * email types, newest first by the order given.
 *
 * A candidate may have been emailed an invite, a reminder, and two stage
 * updates. The recruiter cares about the most recent thing they were sent,
 * because that's the message whose arrival is in question.
 */
export function pickLatestDelivery(
  map: Map<string, DeliveryInfo>,
  recipient: string,
  emailTypes: string[]
): DeliveryInfo | null {
  let best: DeliveryInfo | null = null;
  for (const type of emailTypes) {
    const found = map.get(`${recipient}|${type}`);
    if (!found) continue;
    const bestAt = best?.sentAt?.getTime() ?? 0;
    const foundAt = found.sentAt?.getTime() ?? 0;
    if (!best || foundAt >= bestAt) best = found;
  }
  return best;
}

export type CandidateDeliveryRow = {
  emailType: string;
  subject: string | null;
  sendStatus: string;
  sentAt: Date | null;
  deliveryStatus: DeliveryStatus | null;
  deliveryStatusAt: Date | null;
  deliveryDetail: string | null;
};

/**
 * Every email this candidate was sent, newest first — the detail view's
 * "message history" for one person.
 *
 * Capped rather than unbounded: a candidate who was resent an invite and
 * moved through five stages has maybe a dozen rows, and nobody reads past
 * the first few.
 */
export async function listDeliveriesForCandidate(
  recipient: string,
  limit = 25
): Promise<CandidateDeliveryRow[]> {
  const rows = await prisma.emailLog
    .findMany({
      where: { recipient, emailType: { in: CANDIDATE_EMAIL_TYPES } },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        emailType: true,
        subject: true,
        status: true,
        sentAt: true,
        deliveryStatus: true,
        deliveryStatusAt: true,
        deliveryDetail: true,
      },
    })
    .catch(() => []);

  return rows.map((row) => ({
    emailType: row.emailType,
    subject: row.subject,
    sendStatus: row.status,
    sentAt: row.sentAt,
    deliveryStatus: (row.deliveryStatus as DeliveryStatus | null) ?? null,
    deliveryStatusAt: row.deliveryStatusAt,
    deliveryDetail: row.deliveryDetail,
  }));
}

/**
 * Verifies a Resend (Svix) webhook signature.
 *
 * Implemented here rather than pulling in the `svix` package: it's one HMAC
 * over a documented string, and the scheme has to be understood to be trusted
 * anyway. Without this an unauthenticated POST could mark any email as
 * bounced, which is worse than having no delivery data — a recruiter would
 * stop chasing a candidate who received everything fine.
 *
 * Signature header holds space-separated `v1,<base64>` entries (plural
 * during a secret rotation); any one matching is a pass.
 */
export function verifySvixSignature(args: {
  secret: string;
  id: string | null;
  timestamp: string | null;
  signature: string | null;
  body: string;
  now?: Date;
}): boolean {
  const { secret, id, timestamp, signature, body } = args;
  if (!secret || !id || !timestamp || !signature) return false;

  // Replay window. Svix sends unix seconds; a captured webhook replayed days
  // later must not still be accepted.
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  const nowSec = Math.floor((args.now ?? new Date()).getTime() / 1000);
  if (Math.abs(nowSec - ts) > 5 * 60) return false;

  // Secrets are issued as "whsec_<base64>"; the HMAC key is the decoded
  // base64, not the printable string.
  const raw = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  let key: Buffer;
  try {
    key = Buffer.from(raw, "base64");
  } catch {
    return false;
  }

  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  const expectedBuf = Buffer.from(expected);

  for (const part of signature.split(" ")) {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) continue;
    const candidate = Buffer.from(value);
    // Length check first: timingSafeEqual throws on a length mismatch, and
    // length is not the secret here.
    if (candidate.length !== expectedBuf.length) continue;
    if (timingSafeEqual(candidate, expectedBuf)) return true;
  }

  return false;
}
