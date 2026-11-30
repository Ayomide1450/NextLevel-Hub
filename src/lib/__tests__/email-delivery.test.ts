import { describe, it, expect, beforeEach, vi } from "vitest";
import { createHmac } from "crypto";

const { mockFindFirst, mockUpdate, mockFindMany } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockUpdate: vi.fn(),
  mockFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { emailLog: { findFirst: mockFindFirst, update: mockUpdate, findMany: mockFindMany } },
}));

import {
  recordDeliveryEvent,
  mapResendEvent,
  mapSesNotificationType,
  getDeliveryForRecipients,
  pickLatestDelivery,
  verifySvixSignature,
  CANDIDATE_EMAIL_TYPES,
} from "@/lib/email-delivery";

describe("provider event mapping", () => {
  it("maps the four Resend events we act on and ignores the rest", () => {
    expect(mapResendEvent("email.delivered")).toBe("DELIVERED");
    expect(mapResendEvent("email.bounced")).toBe("BOUNCED");
    expect(mapResendEvent("email.complained")).toBe("COMPLAINED");
    expect(mapResendEvent("email.delivery_delayed")).toBe("DEFERRED");
    expect(mapResendEvent("email.sent")).toBeNull();
    // No OPENED by design — it needs a tracking pixel that most clients
    // block, and a false "not opened" is worse than no signal.
    expect(mapResendEvent("email.opened")).toBeNull();
    expect(mapResendEvent("email.clicked")).toBeNull();
  });

  it("maps SES notification types and ignores the rest", () => {
    expect(mapSesNotificationType("Delivery")).toBe("DELIVERED");
    expect(mapSesNotificationType("Bounce")).toBe("BOUNCED");
    expect(mapSesNotificationType("Complaint")).toBe("COMPLAINED");
    expect(mapSesNotificationType("DeliveryDelay")).toBe("DEFERRED");
    expect(mapSesNotificationType("Send")).toBeNull();
    expect(mapSesNotificationType("Open")).toBeNull();
  });
});

describe("recordDeliveryEvent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue({});
  });

  it("applies the first event for a known message", async () => {
    mockFindFirst.mockResolvedValue({ id: "log-1", deliveryStatus: null });

    const result = await recordDeliveryEvent({ providerMessageId: "msg-1", status: "DELIVERED" });

    expect(result.applied).toBe(true);
    expect(mockUpdate.mock.calls[0][0].data.deliveryStatus).toBe("DELIVERED");
  });

  // Providers deliver webhooks out of order routinely. Applying a late
  // DeliveryDelay over a Delivery would turn a confirmed delivery back into
  // "delayed", which is strictly worse information than we already had.
  it("does not let a lower-ranked late event downgrade what we know", async () => {
    mockFindFirst.mockResolvedValue({ id: "log-1", deliveryStatus: "DELIVERED" });

    const result = await recordDeliveryEvent({ providerMessageId: "msg-1", status: "DEFERRED" });

    expect(result.applied).toBe(false);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  // A complaint happens after delivery and is the more important fact.
  it("lets a complaint overwrite a delivery", async () => {
    mockFindFirst.mockResolvedValue({ id: "log-1", deliveryStatus: "DELIVERED" });

    const result = await recordDeliveryEvent({ providerMessageId: "msg-1", status: "COMPLAINED" });

    expect(result.applied).toBe(true);
  });

  it("re-applying the same status is a no-op, so provider retries are harmless", async () => {
    mockFindFirst.mockResolvedValue({ id: "log-1", deliveryStatus: "DELIVERED" });
    const result = await recordDeliveryEvent({ providerMessageId: "msg-1", status: "DELIVERED" });
    expect(result.applied).toBe(false);
  });

  // Providers retry webhooks, and one for an email sent before this column
  // existed is ordinary rather than a problem.
  it("ignores an unknown message id instead of throwing", async () => {
    mockFindFirst.mockResolvedValue(null);
    const result = await recordDeliveryEvent({ providerMessageId: "unknown", status: "BOUNCED" });
    expect(result.applied).toBe(false);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("ignores an empty message id", async () => {
    const result = await recordDeliveryEvent({ providerMessageId: "", status: "BOUNCED" });
    expect(result.applied).toBe(false);
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("truncates a long provider diagnostic rather than storing an SMTP transcript", async () => {
    mockFindFirst.mockResolvedValue({ id: "log-1", deliveryStatus: null });
    await recordDeliveryEvent({
      providerMessageId: "msg-1",
      status: "BOUNCED",
      detail: "x".repeat(2000),
    });
    expect(mockUpdate.mock.calls[0][0].data.deliveryDetail).toHaveLength(500);
  });

  it("stores when the provider says it happened, not when the webhook arrived", async () => {
    mockFindFirst.mockResolvedValue({ id: "log-1", deliveryStatus: null });
    const occurredAt = new Date("2026-11-30T09:00:00.000Z");
    await recordDeliveryEvent({ providerMessageId: "msg-1", status: "DELIVERED", occurredAt });
    expect(mockUpdate.mock.calls[0][0].data.deliveryStatusAt).toEqual(occurredAt);
  });
});

describe("getDeliveryForRecipients", () => {
  beforeEach(() => vi.clearAllMocks());

  it("skips the query entirely for an empty list", async () => {
    const result = await getDeliveryForRecipients([], CANDIDATE_EMAIL_TYPES);
    expect(result.size).toBe(0);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  // A resent invite's delivery status has to win over the original's.
  it("keeps the newest row per recipient and type", async () => {
    mockFindMany.mockResolvedValue([
      {
        recipient: "ada@example.com",
        emailType: "COMPANY_INTERVIEW_INVITE",
        status: "SENT",
        sentAt: new Date("2026-11-28T10:00:00Z"),
        deliveryStatus: "BOUNCED",
        deliveryStatusAt: new Date("2026-11-28T10:01:00Z"),
        deliveryDetail: "mailbox not found",
      },
      {
        recipient: "ada@example.com",
        emailType: "COMPANY_INTERVIEW_INVITE",
        status: "SENT",
        sentAt: new Date("2026-11-29T10:00:00Z"),
        deliveryStatus: "DELIVERED",
        deliveryStatusAt: new Date("2026-11-29T10:01:00Z"),
        deliveryDetail: null,
      },
    ]);

    const result = await getDeliveryForRecipients(["ada@example.com"], ["COMPANY_INTERVIEW_INVITE"]);

    expect(result.get("ada@example.com|COMPANY_INTERVIEW_INVITE")?.status).toBe("DELIVERED");
  });

  // An unconfirmed email must not read as a failed one.
  it("reports a missing webhook as null, not as a failure", async () => {
    mockFindMany.mockResolvedValue([
      {
        recipient: "ada@example.com",
        emailType: "COMPANY_INTERVIEW_INVITE",
        status: "SENT",
        sentAt: new Date(),
        deliveryStatus: null,
        deliveryStatusAt: null,
        deliveryDetail: null,
      },
    ]);

    const result = await getDeliveryForRecipients(["ada@example.com"], ["COMPANY_INTERVIEW_INVITE"]);
    const info = result.get("ada@example.com|COMPANY_INTERVIEW_INVITE");

    expect(info?.status).toBeNull();
    expect(info?.sendStatus).toBe("SENT");
  });
});

describe("pickLatestDelivery", () => {
  it("picks the most recently sent across several email types", () => {
    const map = new Map([
      [
        "ada@example.com|COMPANY_INTERVIEW_INVITE",
        { status: null, statusAt: null, detail: null, sendStatus: "SENT", sentAt: new Date("2026-11-28T10:00:00Z") },
      ],
      [
        "ada@example.com|CANDIDATE_STAGE_REJECTED",
        {
          status: "DELIVERED" as const,
          statusAt: null,
          detail: null,
          sendStatus: "SENT",
          sentAt: new Date("2026-11-30T10:00:00Z"),
        },
      ],
    ]);

    const picked = pickLatestDelivery(map, "ada@example.com", [
      "COMPANY_INTERVIEW_INVITE",
      "CANDIDATE_STAGE_REJECTED",
    ]);

    expect(picked?.status).toBe("DELIVERED");
  });

  it("returns null for a candidate with no logged emails", () => {
    expect(pickLatestDelivery(new Map(), "nobody@example.com", CANDIDATE_EMAIL_TYPES)).toBeNull();
  });
});

describe("CANDIDATE_EMAIL_TYPES", () => {
  // Generated from the stage list rather than hand-listed, so a new stage
  // can't be silently missing from the delivery view.
  it("covers the invite, both reminders, and every stage email", () => {
    expect(CANDIDATE_EMAIL_TYPES).toContain("COMPANY_INTERVIEW_INVITE");
    expect(CANDIDATE_EMAIL_TYPES).toContain("INTERVIEW_INVITE_REMINDER");
    expect(CANDIDATE_EMAIL_TYPES).toContain("INTERVIEW_RESUME_REMINDER");
    for (const stage of ["SHORTLISTED", "ASSESSMENT", "FINAL_INTERVIEW", "REFERENCE_CHECK", "OFFER", "ACCEPTED", "REJECTED"]) {
      expect(CANDIDATE_EMAIL_TYPES).toContain(`CANDIDATE_STAGE_${stage}`);
    }
  });
});

// Without a verified signature, an unauthenticated POST could mark any email
// as bounced — worse than having no delivery data, because a recruiter would
// stop chasing a candidate who received everything fine.
describe("verifySvixSignature", () => {
  const secret = "whsec_" + Buffer.from("super-secret-key").toString("base64");
  const id = "msg_123";
  const body = JSON.stringify({ type: "email.delivered", data: { email_id: "abc" } });
  const now = new Date("2026-11-30T12:00:00.000Z");
  const timestamp = String(Math.floor(now.getTime() / 1000));

  function sign(forBody = body, forTimestamp = timestamp, forId = id): string {
    const key = Buffer.from(secret.slice(6), "base64");
    return "v1," + createHmac("sha256", key).update(`${forId}.${forTimestamp}.${forBody}`).digest("base64");
  }

  it("accepts a correctly signed payload", () => {
    expect(verifySvixSignature({ secret, id, timestamp, signature: sign(), body, now })).toBe(true);
  });

  it("rejects a tampered body", () => {
    const signature = sign();
    const tampered = JSON.stringify({ type: "email.bounced", data: { email_id: "abc" } });
    expect(verifySvixSignature({ secret, id, timestamp, signature, body: tampered, now })).toBe(false);
  });

  it("rejects a signature made with a different secret", () => {
    const otherKey = Buffer.from("wrong-key");
    const forged =
      "v1," + createHmac("sha256", otherKey).update(`${id}.${timestamp}.${body}`).digest("base64");
    expect(verifySvixSignature({ secret, id, timestamp, signature: forged, body, now })).toBe(false);
  });

  // A captured webhook replayed days later must not still be accepted.
  it("rejects a stale timestamp outside the replay window", () => {
    const old = String(Math.floor(now.getTime() / 1000) - 3600);
    expect(verifySvixSignature({ secret, id, timestamp: old, signature: sign(body, old), body, now })).toBe(false);
  });

  it("rejects missing headers rather than passing by default", () => {
    expect(verifySvixSignature({ secret, id: null, timestamp, signature: sign(), body, now })).toBe(false);
    expect(verifySvixSignature({ secret, id, timestamp: null, signature: sign(), body, now })).toBe(false);
    expect(verifySvixSignature({ secret, id, timestamp, signature: null, body, now })).toBe(false);
    expect(verifySvixSignature({ secret: "", id, timestamp, signature: sign(), body, now })).toBe(false);
  });

  // Plural v1 entries occur during a secret rotation; any one matching passes.
  it("accepts when one of several signatures matches", () => {
    const signature = `v1,ZmFrZQ== ${sign()}`;
    expect(verifySvixSignature({ secret, id, timestamp, signature, body, now })).toBe(true);
  });

  it("rejects a non-numeric timestamp", () => {
    expect(verifySvixSignature({ secret, id, timestamp: "not-a-number", signature: sign(), body, now })).toBe(false);
  });
});
