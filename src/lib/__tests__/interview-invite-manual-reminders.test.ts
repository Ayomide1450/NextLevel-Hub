import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockFindMany, mockUpdate, mockSendReminder, mockRecordEvent, mockResolveSender, mockCount } = vi.hoisted(
  () => ({
    mockFindMany: vi.fn(),
    mockUpdate: vi.fn(),
    mockSendReminder: vi.fn(),
    mockRecordEvent: vi.fn(),
    mockResolveSender: vi.fn(async () => ({ replyTo: "hello@verisca.org", logoUrl: null })),
    // Counts the expired NOT_STARTED invites that are excluded from the
    // send and reported as needing a Resend instead.
    mockCount: vi.fn(async () => 0),
  })
);

vi.mock("@/lib/prisma", () => ({
  prisma: { interviewInvite: { findMany: mockFindMany, update: mockUpdate, count: mockCount } },
}));
vi.mock("@/lib/email", () => ({ sendInterviewInviteReminderEmail: mockSendReminder }));
vi.mock("@/lib/interview-invite-events", () => ({ recordInviteEvent: mockRecordEvent }));
vi.mock("@/lib/error-log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/company-sender", () => ({
  resolveCompanySender: mockResolveSender,
  brandedCompanyName: (s: { companyName?: string | null }, r: string) => s.companyName?.trim() || r,
}));

import {
  sendManualInviteReminders,
  isReminderGroup,
  MANUAL_REMINDER_COOLDOWN_MS,
} from "@/lib/interview-invite-manual-reminders";

const NOW = new Date("2026-11-30T12:00:00.000Z");
const ACTOR = { id: "rec-1", name: "Sarah Hiring" };

function invite(overrides: Record<string, unknown> = {}) {
  return {
    id: "invite-1",
    status: "PENDING",
    recruiterId: "owner-1",
    candidateName: "Ada Lovelace",
    candidateEmail: "ada@example.com",
    companyName: "Verisca",
    roleTitle: "Backend Engineer",
    token: "tok-1",
    expiresAt: new Date("2026-12-01T12:00:00.000Z"),
    reminderSentAt: null,
    ...overrides,
  };
}

describe("sendManualInviteReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendReminder.mockResolvedValue({ success: true, outcome: "SENT" });
    mockUpdate.mockResolvedValue({});
    mockRecordEvent.mockResolvedValue(undefined);
    mockResolveSender.mockResolvedValue({ replyTo: "hello@verisca.org", logoUrl: null });
  });

  it("validates the group so a typo can't silently mail nobody", () => {
    expect(isReminderGroup("NOT_STARTED")).toBe(true);
    expect(isReminderGroup("IN_PROGRESS")).toBe(true);
    expect(isReminderGroup("PENDING")).toBe(false);
    expect(isReminderGroup(undefined)).toBe(false);
  });

  // The two buttons must not reach into each other's group: "remind everyone
  // to start" landing in a half-finished candidate's inbox tells them to do
  // something they already did.
  it("queries only PENDING invites for NOT_STARTED", async () => {
    mockFindMany.mockResolvedValue([]);
    await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);
    expect(mockFindMany.mock.calls[0][0].where.status).toEqual({ in: ["PENDING"] });
  });

  it("queries only STARTED invites for IN_PROGRESS", async () => {
    mockFindMany.mockResolvedValue([]);
    await sendManualInviteReminders("IN_PROGRESS", ["owner-1"], ACTOR, NOW);
    expect(mockFindMany.mock.calls[0][0].where.status).toEqual({ in: ["STARTED"] });
  });

  // Team-wide, like every other interview query — a colleague chasing the
  // workspace's candidates must reach the ones the owner invited.
  it("scopes to the whole team and excludes deleted invites", async () => {
    mockFindMany.mockResolvedValue([]);
    await sendManualInviteReminders("NOT_STARTED", ["owner-1", "mate-2"], ACTOR, NOW);
    const where = mockFindMany.mock.calls[0][0].where;
    expect(where.recruiterId).toEqual({ in: ["owner-1", "mate-2"] });
    expect(where.deletedAt).toBeNull();
  });

  it("sends and logs a recruiter-attributed event", async () => {
    mockFindMany.mockResolvedValue([invite()]);

    const result = await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);

    expect(result.sent).toBe(1);
    expect(result.skippedRecent).toBe(0);
    expect(mockSendReminder).toHaveBeenCalledTimes(1);
    // Attribution is the point of the trail: "Sarah chased them", not "the
    // system chased them".
    expect(mockRecordEvent.mock.calls[0][0]).toMatchObject({
      type: "REMINDER_SENT",
      actorType: "RECRUITER",
      actorId: "rec-1",
      actorName: "Sarah Hiring",
    });
  });

  it("passes resuming for a half-finished interview, not for an unopened one", async () => {
    mockFindMany.mockResolvedValue([invite({ status: "STARTED" })]);
    await sendManualInviteReminders("IN_PROGRESS", ["owner-1"], ACTOR, NOW);
    expect(mockSendReminder.mock.calls[0][6]).toMatchObject({ resuming: true });

    vi.clearAllMocks();
    mockSendReminder.mockResolvedValue({ success: true, outcome: "SENT" });
    mockUpdate.mockResolvedValue({});
    mockResolveSender.mockResolvedValue({ replyTo: "hello@verisca.org", logoUrl: null });
    mockFindMany.mockResolvedValue([invite({ status: "PENDING" })]);
    await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);
    expect(mockSendReminder.mock.calls[0][6]).toMatchObject({ resuming: false });
  });

  // The button is one click, and these are cold emails to strangers. Without
  // this, an impatient recruiter can mail the same person repeatedly in an
  // afternoon and get the company's domain marked as spam.
  it("skips a candidate reminded inside the cooldown", async () => {
    mockFindMany.mockResolvedValue([
      invite({ reminderSentAt: new Date(NOW.getTime() - 60 * 60 * 1000) }), // 1h ago
    ]);

    const result = await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);

    expect(result.sent).toBe(0);
    expect(result.skippedRecent).toBe(1);
    expect(mockSendReminder).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled(); // not re-stamped, so the cooldown still ends when it should
  });

  it("sends again once the cooldown has passed", async () => {
    mockFindMany.mockResolvedValue([
      invite({ reminderSentAt: new Date(NOW.getTime() - MANUAL_REMINDER_COOLDOWN_MS - 1000) }),
    ]);

    const result = await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);

    expect(result.sent).toBe(1);
    expect(result.skippedRecent).toBe(0);
  });

  // Stamped before the send: a crash mid-batch costs one missed reminder,
  // never a row that re-sends on every subsequent click.
  it("stamps reminderSentAt before attempting the send", async () => {
    const order: string[] = [];
    mockFindMany.mockResolvedValue([invite()]);
    mockUpdate.mockImplementation(async () => {
      order.push("stamp");
      return {};
    });
    mockSendReminder.mockImplementation(async () => {
      order.push("send");
      return { success: true, outcome: "SENT" };
    });

    await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);

    expect(order).toEqual(["stamp", "send"]);
  });

  it("counts a failed send without sinking the rest of the batch", async () => {
    mockFindMany.mockResolvedValue([invite({ id: "a" }), invite({ id: "b", candidateEmail: "b@x.com" })]);
    mockSendReminder
      .mockRejectedValueOnce(new Error("provider down"))
      .mockResolvedValueOnce({ success: true, outcome: "SENT" });

    const result = await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);

    expect(result.considered).toBe(2);
    expect(result.sent).toBe(1);
    expect(result.failed).toBe(1);
  });

  // THE bug this feature shipped with. The reminder email's idempotency key
  // was constant per invite, so the automatic sweep's single send claimed it
  // and every manual reminder afterwards collided — reported to the recruiter
  // as "Reminded 0 candidates. 11 didn't send." for eleven people who had all
  // already been emailed, with "let them know another way" next to it.
  it("reports an already-delivered reminder as delivered, never as a failure", async () => {
    mockFindMany.mockResolvedValue([invite({ id: "a" }), invite({ id: "b", candidateEmail: "b@x.com" })]);
    mockSendReminder.mockResolvedValue({ success: true, outcome: "DUPLICATE" });

    const result = await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);

    expect(result.alreadyDelivered).toBe(2);
    expect(result.failed).toBe(0);
    expect(result.sent).toBe(0);
  });

  // The nonce is what stops the collision above from recurring: each send
  // gets its own key, so a legitimate second reminder is a second email.
  it("scopes the idempotency key to this send so a second reminder can go out", async () => {
    mockFindMany.mockResolvedValue([invite()]);

    await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);

    expect(mockSendReminder.mock.calls[0][6].reminderNonce).toBe(NOW.toISOString());
  });

  // Without this, a send that never happened still burns the 6-hour cooldown,
  // so the recruiter gets "didn't send" and then "already reminded" and can
  // never actually get a reminder out.
  it("restores the cooldown when the send fails, so a retry is possible", async () => {
    const earlier = new Date("2026-11-20T08:00:00.000Z");
    mockFindMany.mockResolvedValue([invite({ reminderSentAt: earlier })]);
    mockSendReminder.mockResolvedValue({ success: false, outcome: "FAILED" });

    await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);

    const stamps = mockUpdate.mock.calls.map((c) => c[0].data.reminderSentAt);
    expect(stamps[0]).toBe(NOW);
    expect(stamps[stamps.length - 1]).toBe(earlier);
  });

  // A failure the recruiter is told to act on has to be retraceable by that
  // same recruiter — ErrorLog is admin-only.
  it("puts a failed reminder on the candidate's own timeline", async () => {
    mockFindMany.mockResolvedValue([invite()]);
    mockSendReminder.mockResolvedValue({ success: false, outcome: "FAILED" });

    await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);

    const failure = mockRecordEvent.mock.calls.find((c) => c[0].type === "REMINDER_FAILED");
    expect(failure).toBeDefined();
    expect(failure?.[0].message).toContain("ada@example.com");
    expect(mockRecordEvent.mock.calls.some((c) => c[0].type === "REMINDER_SENT")).toBe(false);
  });

  it("resolves the company sender once per owning recruiter, not per candidate", async () => {
    mockFindMany.mockResolvedValue([
      invite({ id: "a", recruiterId: "owner-1" }),
      invite({ id: "b", recruiterId: "owner-1", candidateEmail: "b@x.com" }),
      invite({ id: "c", recruiterId: "owner-2", candidateEmail: "c@x.com" }),
    ]);

    await sendManualInviteReminders("NOT_STARTED", ["owner-1", "owner-2"], ACTOR, NOW);

    expect(mockResolveSender).toHaveBeenCalledTimes(2);
  });

  // REVERSED, and the old test is left described here because its reasoning
  // was half right and that is the trap.
  //
  // It said: an expired unopened invite is "precisely the candidate a
  // recruiter needs to notice, and a silently-skipped row reads as a broken
  // button". The second half holds — silence does read as broken. The first
  // half does not follow from it. Noticing is the RECRUITER's need, and the
  // old behaviour met it by emailing the CANDIDATE a link that cannot work:
  // isInviteUsable fails once expiresAt passes, and unlike the STARTED case
  // the verify route has no `resumingInProgress` escape hatch, so a PENDING
  // candidate following that link is simply turned away.
  //
  // So the row is still not silently skipped — it is counted and reported as
  // expiredNeedsResend, which tells the recruiter the thing they needed to
  // notice AND the action that helps (Resend issues a fresh 48h link). What
  // changed is that nobody is emailed a dead link to achieve it.
  it("excludes expired invites from the not-started group", async () => {
    mockFindMany.mockResolvedValue([]);
    await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);
    expect(mockFindMany.mock.calls[0][0].where.expiresAt).toEqual({ gt: NOW });
  });

  // A STARTED candidate really can resume past expiry, so this group keeps
  // no upper bound — chasing them is the entire point of it.
  it("still chases in-progress candidates past expiry", async () => {
    mockFindMany.mockResolvedValue([]);
    await sendManualInviteReminders("IN_PROGRESS", ["owner-1"], ACTOR, NOW);
    expect(mockFindMany.mock.calls[0][0].where.expiresAt).toBeUndefined();
  });

  it("reports the expired ones as needing a resend", async () => {
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(11);
    const result = await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);
    expect(result.expiredNeedsResend).toBe(11);
  });
});
