import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockFindMany, mockUpdate, mockSendReminder, mockRecordEvent, mockResolveSender } = vi.hoisted(
  () => ({
    mockFindMany: vi.fn(),
    mockUpdate: vi.fn(),
    mockSendReminder: vi.fn(),
    mockRecordEvent: vi.fn(),
    mockResolveSender: vi.fn(async () => ({ replyTo: "hello@verisca.org", logoUrl: null })),
  })
);

vi.mock("@/lib/prisma", () => ({
  prisma: { interviewInvite: { findMany: mockFindMany, update: mockUpdate } },
}));
vi.mock("@/lib/email", () => ({ sendInterviewInviteReminderEmail: mockSendReminder }));
vi.mock("@/lib/interview-invite-events", () => ({ recordInviteEvent: mockRecordEvent }));
vi.mock("@/lib/error-log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/company-sender", () => ({ resolveCompanySender: mockResolveSender }));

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
    mockSendReminder.mockResolvedValue({ success: true });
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
    mockSendReminder.mockResolvedValue({ success: true });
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
      return { success: true };
    });

    await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);

    expect(order).toEqual(["stamp", "send"]);
  });

  it("counts a failed send without sinking the rest of the batch", async () => {
    mockFindMany.mockResolvedValue([invite({ id: "a" }), invite({ id: "b", candidateEmail: "b@x.com" })]);
    mockSendReminder
      .mockRejectedValueOnce(new Error("provider down"))
      .mockResolvedValueOnce({ success: true });

    const result = await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);

    expect(result.considered).toBe(2);
    expect(result.sent).toBe(1);
    expect(result.failed).toBe(1);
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

  // An unopened invite that already expired is deliberately NOT filtered out:
  // that's precisely the candidate a recruiter needs to notice, and a
  // silently-skipped row reads as a broken button.
  it("does not filter on expiresAt", async () => {
    mockFindMany.mockResolvedValue([]);
    await sendManualInviteReminders("NOT_STARTED", ["owner-1"], ACTOR, NOW);
    expect(mockFindMany.mock.calls[0][0].where.expiresAt).toBeUndefined();
  });
});
