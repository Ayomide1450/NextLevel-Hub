import { describe, it, expect, beforeEach, vi } from "vitest";

const h = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  slotUpdateMany: vi.fn(),
  sendReminder: vi.fn(),
  recordEvent: vi.fn(),
  notifyLapsed: vi.fn(),
  resolveSender: vi.fn(async () => ({ replyTo: "jobs@verisca.org", logoUrl: null })),
  logError: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    finalInterview: { findMany: h.findMany, updateMany: h.updateMany },
    interviewSlot: { updateMany: h.slotUpdateMany },
  },
}));
vi.mock("@/lib/email", () => ({ sendFinalInterviewReminderEmail: h.sendReminder }));
vi.mock("@/lib/interview-invite-events", () => ({ recordInviteEvent: h.recordEvent }));
vi.mock("@/lib/interview-invite-notify", () => ({
  notifyFinalInterviewOfferLapsed: h.notifyLapsed,
}));
vi.mock("@/lib/company-sender", () => ({
  resolveCompanySender: h.resolveSender,
  brandedCompanyName: (s: { companyName?: string | null }, r: string) => s.companyName?.trim() || r,
}));
vi.mock("@/lib/error-log", () => ({ logError: h.logError }));

import {
  sendDueFinalInterviewReminders,
  closeLapsedFinalInterviewOffers,
} from "@/lib/final-interview-sweeps";

const NOW = new Date("2026-12-03T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;

function booked(over: Record<string, unknown> = {}) {
  return {
    id: "fi-1",
    token: "t".repeat(64),
    scheduledAt: new Date(NOW.getTime() + 24 * HOUR),
    durationMins: 45,
    format: "VIDEO",
    inviteId: "inv-1",
    invite: {
      candidateName: "Ada Lovelace",
      candidateEmail: "ada@example.com",
      companyName: "Verisca",
      roleTitle: "Backend Engineer",
      recruiterId: "rec-1",
    },
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.findMany.mockResolvedValue([booked()]);
  h.updateMany.mockResolvedValue({ count: 1 });
  h.slotUpdateMany.mockResolvedValue({ count: 2 });
  h.sendReminder.mockResolvedValue({ success: true, outcome: "SENT" });
  h.recordEvent.mockResolvedValue(undefined);
  h.notifyLapsed.mockResolvedValue(undefined);
});

describe("sendDueFinalInterviewReminders", () => {
  it("reminds the candidate and records it", async () => {
    const result = await sendDueFinalInterviewReminders(NOW);

    expect(h.sendReminder).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ considered: 1, actioned: 1, failed: 0 });
    expect(h.recordEvent.mock.calls[0][0].actorType).toBe("SYSTEM");
  });

  // Only booked interviews. A cancelled or already-completed one has nothing
  // to remind anybody about.
  it("only looks at scheduled interviews that have not been reminded", async () => {
    await sendDueFinalInterviewReminders(NOW);

    const where = h.findMany.mock.calls[0][0].where;
    expect(where.status).toBe("SCHEDULED");
    expect(where.reminderSentAt).toBeNull();
    expect(where.invite).toEqual({ deletedAt: null });
  });

  // A window rather than a point, because the sweep runs hourly and an exact
  // "24 hours before" would be missed by any run that didn't line up.
  it("looks for interviews inside a window, not at an exact moment", async () => {
    await sendDueFinalInterviewReminders(NOW);

    const range = h.findMany.mock.calls[0][0].where.scheduledAt;
    expect(range.gte.getTime()).toBeGreaterThan(NOW.getTime());
    expect(range.lte.getTime()).toBeGreaterThan(range.gte.getTime());
  });

  // An interview booked for two hours' time must not be "reminded" about —
  // the confirmation they just received IS the reminder, and a second one a
  // minute later reads as a system fault.
  it("does not remind about an interview that is imminent", async () => {
    const range = (await (async () => {
      await sendDueFinalInterviewReminders(NOW);
      return h.findMany.mock.calls[0][0].where.scheduledAt;
    })()) as { gte: Date };
    expect(range.gte.getTime() - NOW.getTime()).toBeGreaterThanOrEqual(2 * HOUR);
  });

  // The claim happens BEFORE the send, so the worst case is a reminder
  // nobody received rather than four reminders in a row.
  it("claims the row before sending", async () => {
    const order: string[] = [];
    h.updateMany.mockImplementation(async () => {
      order.push("claim");
      return { count: 1 };
    });
    h.sendReminder.mockImplementation(async () => {
      order.push("send");
      return { success: true, outcome: "SENT" };
    });

    await sendDueFinalInterviewReminders(NOW);
    expect(order).toEqual(["claim", "send"]);
  });

  it("skips a row another run already claimed, without emailing", async () => {
    h.updateMany.mockResolvedValue({ count: 0 });

    const result = await sendDueFinalInterviewReminders(NOW);

    expect(h.sendReminder).not.toHaveBeenCalled();
    expect(result.actioned).toBe(0);
  });

  // DUPLICATE means the provider already holds this exact reminder, so the
  // candidate HAS been told — the mistake the reminder feature made once.
  it("does not treat an already-delivered reminder as a failure", async () => {
    h.sendReminder.mockResolvedValue({ success: false, outcome: "DUPLICATE" });

    const result = await sendDueFinalInterviewReminders(NOW);
    expect(result).toMatchObject({ actioned: 1, failed: 0 });
  });

  it("reports a genuine send failure", async () => {
    h.sendReminder.mockResolvedValue({ success: false, outcome: "FAILED" });

    const result = await sendDueFinalInterviewReminders(NOW);
    expect(result).toMatchObject({ actioned: 0, failed: 1 });
  });

  it("keeps going when one row throws", async () => {
    h.findMany.mockResolvedValue([booked({ id: "a" }), booked({ id: "b" })]);
    h.updateMany.mockRejectedValueOnce(new Error("db blip"));

    const result = await sendDueFinalInterviewReminders(NOW);
    expect(result).toMatchObject({ actioned: 1, failed: 1 });
    expect(h.logError).toHaveBeenCalled();
  });
});

function lapsed(over: Record<string, unknown> = {}) {
  return {
    id: "fi-2",
    inviteId: "inv-2",
    slots: [
      { startsAt: new Date(NOW.getTime() - 2 * HOUR), status: "OPEN" },
      { startsAt: new Date(NOW.getTime() - HOUR), status: "OPEN" },
    ],
    invite: { candidateName: "Grace Hopper", roleTitle: "Platform Engineer", recruiterId: "rec-1" },
    ...over,
  };
}

describe("closeLapsedFinalInterviewOffers", () => {
  beforeEach(() => {
    h.findMany.mockResolvedValue([lapsed()]);
  });

  it("cancels the dead offer and tells the recruiter", async () => {
    const result = await closeLapsedFinalInterviewOffers(NOW);

    expect(h.updateMany.mock.calls[0][0].data.status).toBe("CANCELLED");
    expect(h.notifyLapsed).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ considered: 1, actioned: 1, failed: 0 });
  });

  // An unanswered offer is not a decision about the candidate. The sweeps
  // that DO send rejections are deliberately separate from this one.
  it("never rejects the candidate", async () => {
    await closeLapsedFinalInterviewOffers(NOW);

    const statuses = h.updateMany.mock.calls.map((c) => c[0].data.status);
    expect(statuses).not.toContain("REJECTED");
    // And the invite's own stage is never touched here.
    expect(h.recordEvent.mock.calls[0][0].type).toBe("FINAL_INTERVIEW_CANCELLED");
  });

  it("leaves an offer alone while one time is still choosable", async () => {
    h.findMany.mockResolvedValue([
      lapsed({
        slots: [
          { startsAt: new Date(NOW.getTime() - HOUR), status: "OPEN" },
          { startsAt: new Date(NOW.getTime() + 48 * HOUR), status: "OPEN" },
        ],
      }),
    ]);

    const result = await closeLapsedFinalInterviewOffers(NOW);

    expect(result.actioned).toBe(0);
    expect(h.notifyLapsed).not.toHaveBeenCalled();
  });

  it("withdraws the remaining open slots", async () => {
    await closeLapsedFinalInterviewOffers(NOW);

    expect(h.slotUpdateMany).toHaveBeenCalledWith({
      where: { finalInterviewId: "fi-2", status: "OPEN" },
      data: { status: "WITHDRAWN" },
    });
  });

  it("skips a row another run already cancelled", async () => {
    h.updateMany.mockResolvedValue({ count: 0 });

    const result = await closeLapsedFinalInterviewOffers(NOW);

    expect(result.actioned).toBe(0);
    expect(h.notifyLapsed).not.toHaveBeenCalled();
  });

  it("only considers offers nobody has booked", async () => {
    await closeLapsedFinalInterviewOffers(NOW);
    expect(h.findMany.mock.calls[0][0].where.status).toBe("AWAITING_CANDIDATE");
  });
});
