import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockFindMany, mockUpdate, mockSendReminder, mockRecordEvent } = vi.hoisted(() => ({
  mockFindMany: vi.fn(),
  mockUpdate: vi.fn(),
  mockSendReminder: vi.fn(),
  mockRecordEvent: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { interviewInvite: { findMany: mockFindMany, update: mockUpdate } },
}));
vi.mock("@/lib/email", () => ({ sendInterviewInviteReminderEmail: mockSendReminder }));
vi.mock("@/lib/interview-invite-events", () => ({ recordInviteEvent: mockRecordEvent }));
vi.mock("@/lib/error-log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/company-sender", () => ({
  resolveCompanySender: vi.fn(async () => ({
    replyTo: "hello@verisca.org",
    logoUrl: null,
    companyName: null,
  })),
  brandedCompanyName: (s: { companyName?: string | null }, r: string) => s.companyName?.trim() || r,
}));

import { sendDueInviteReminders } from "@/lib/interview-invite-reminders";

const NOW = new Date("2026-11-30T12:00:00.000Z");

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
    expiresAt: new Date("2026-11-30T18:00:00.000Z"), // 6h left
    ...overrides,
  };
}

describe("sendDueInviteReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue({});
    mockSendReminder.mockResolvedValue({ success: true });
    mockRecordEvent.mockResolvedValue(undefined);
  });

  it("only considers unfinished, un-reminded, undeleted invites inside the final window", async () => {
    mockFindMany.mockResolvedValue([]);

    await sendDueInviteReminders(NOW);

    const where = mockFindMany.mock.calls[0][0].where;
    // Both the never-started and the stopped-partway candidate get chased.
    // COMPLETED needs nothing; REVOKED was deliberately switched off by the
    // company, and reminding someone about a revoked invite is worse than
    // silence.
    expect(where.status).toEqual({ in: ["PENDING", "STARTED"] });
    expect(where.reminderSentAt).toBeNull();
    expect(where.deletedAt).toBeNull();
    // Not already dead — a reminder about an expired invite just advertises
    // a broken link.
    expect(where.expiresAt.gt).toEqual(NOW);
    // 12 hours past NOW — the last stretch of the 48-hour window, so the
    // reminder reads as "today is your last chance".
    expect(where.expiresAt.lte).toEqual(new Date("2026-12-01T00:00:00.000Z"));
  });

  it("takes the closest to expiry first and caps the batch", async () => {
    mockFindMany.mockResolvedValue([]);
    await sendDueInviteReminders(NOW);

    expect(mockFindMany.mock.calls[0][0].orderBy).toEqual({ expiresAt: "asc" });
    expect(mockFindMany.mock.calls[0][0].take).toBe(10);
  });

  it("sends the reminder and records it on the accountability trail", async () => {
    mockFindMany.mockResolvedValue([invite()]);

    const result = await sendDueInviteReminders(NOW);

    expect(result).toEqual({ considered: 1, sent: 1, failed: 0 });
    const args = mockSendReminder.mock.calls[0];
    expect(args[0]).toBe("ada@example.com");
    expect(args[2]).toBe("Verisca");
    // Links to the landing page WITHOUT ?c= — only the code's hash is
    // stored, and minting a fresh one would invalidate the link in the email
    // the candidate already has.
    expect(String(args[4])).toContain("/interview/invite/tok-1");
    expect(String(args[4])).not.toContain("?c=");
    expect(args[6]).toMatchObject({ resuming: false, replyToEmail: "hello@verisca.org" });
    expect(mockRecordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: "REMINDER_SENT", actorType: "SYSTEM" })
    );
  });

  // Stamped before the send: the worst case becomes one candidate who misses
  // a reminder, rather than a row that stays due forever and re-sends on
  // every hourly tick until the invite expires.
  it("marks the invite as reminded before attempting the send", async () => {
    mockFindMany.mockResolvedValue([invite()]);

    await sendDueInviteReminders(NOW);

    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "invite-1" },
      data: { reminderSentAt: NOW },
    });
    expect(mockUpdate.mock.invocationCallOrder[0]).toBeLessThan(mockSendReminder.mock.invocationCallOrder[0]);
  });

  it("counts a failed send without stopping the rest of the batch", async () => {
    mockFindMany.mockResolvedValue([invite(), invite({ id: "invite-2", candidateEmail: "b@example.com" })]);
    mockSendReminder.mockResolvedValueOnce({ success: false }).mockResolvedValueOnce({ success: true });

    const result = await sendDueInviteReminders(NOW);

    expect(result).toEqual({ considered: 2, sent: 1, failed: 1 });
    expect(mockSendReminder).toHaveBeenCalledTimes(2);
  });

  it("survives a send that throws", async () => {
    mockFindMany.mockResolvedValue([invite()]);
    mockSendReminder.mockRejectedValue(new Error("provider exploded"));

    const result = await sendDueInviteReminders(NOW);

    expect(result).toEqual({ considered: 1, sent: 0, failed: 1 });
    // Still stamped, so the next hourly tick doesn't retry it forever.
    expect(mockUpdate).toHaveBeenCalled();
  });

  it("does nothing when nothing is due", async () => {
    mockFindMany.mockResolvedValue([]);

    const result = await sendDueInviteReminders(NOW);

    expect(result).toEqual({ considered: 0, sent: 0, failed: 0 });
    expect(mockSendReminder).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  // Someone who started and stopped is the likeliest to convert — they've
  // already granted camera access and answered something. The copy must tell
  // them their answers are saved, since assuming otherwise is the main reason
  // people never come back.
  it("marks a half-finished interview as resuming, with its own event wording", async () => {
    mockFindMany.mockResolvedValue([invite({ status: "STARTED" })]);

    const result = await sendDueInviteReminders(NOW);

    expect(result.sent).toBe(1);
    expect(mockSendReminder.mock.calls[0][6]).toMatchObject({ resuming: true });
    expect(mockRecordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining("started but not finished") })
    );
  });
});
