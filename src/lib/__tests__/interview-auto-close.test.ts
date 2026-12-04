import { describe, it, expect, beforeEach, vi } from "vitest";

const h = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  assessmentFindMany: vi.fn(),
  sendEmail: vi.fn(),
  recordEvent: vi.fn(),
  resolveSender: vi.fn(async () => ({ replyTo: "jobs@verisca.org", logoUrl: null })),
  logError: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    interviewInvite: { findMany: h.findMany, updateMany: h.updateMany },
    candidateAssessment: { findMany: h.assessmentFindMany },
  },
}));
vi.mock("@/lib/email", () => ({ sendInterviewNotCompletedEmail: h.sendEmail }));
vi.mock("@/lib/interview-invite-events", () => ({ recordInviteEvent: h.recordEvent }));
vi.mock("@/lib/company-sender", () => ({
  resolveCompanySender: h.resolveSender,
  brandedCompanyName: (s: { companyName?: string | null }, r: string) => s.companyName?.trim() || r,
}));
vi.mock("@/lib/error-log", () => ({ logError: h.logError }));

import {
  autoCloseUnfinishedInterviews,
  autoCloseUnfinishedAssessments,
  AUTO_CLOSE_GRACE_MS,
} from "@/lib/interview-auto-close";

const NOW = new Date("2026-12-02T12:00:00.000Z");

function invite(over: Record<string, unknown> = {}) {
  return {
    id: "inv-1",
    recruiterId: "rec-1",
    candidateName: "Ada Lovelace",
    candidateEmail: "ada@example.com",
    companyName: "Verisca",
    roleTitle: "Backend Engineer",
    status: "PENDING",
    ...over,
  };
}

describe("autoCloseUnfinishedInterviews", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.findMany.mockResolvedValue([invite()]);
    h.updateMany.mockResolvedValue({ count: 1 });
    h.sendEmail.mockResolvedValue({ success: true, outcome: "SENT" });
    h.recordEvent.mockResolvedValue(undefined);
  });

  // A recruiter who spots an expiry the next morning and hits Resend must
  // win that race. The reminder flow now explicitly tells them to Resend
  // expired invites, so closing at expiry+0 would make the two features
  // fight each other.
  it("waits out a grace period rather than closing at expiry", async () => {
    await autoCloseUnfinishedInterviews(NOW);

    const where = h.findMany.mock.calls[0][0].where;
    expect(where.expiresAt.lt).toEqual(new Date(NOW.getTime() - AUTO_CLOSE_GRACE_MS));
    expect(AUTO_CLOSE_GRACE_MS).toBe(48 * 60 * 60 * 1000);
  });

  // If anyone has made a decision about this candidate, that judgment
  // outranks a deadline — an interview isn't the only basis for one.
  it("only touches candidates still at the default stage", async () => {
    await autoCloseUnfinishedInterviews(NOW);

    const where = h.findMany.mock.calls[0][0].where;
    expect(where.stage).toBe("INTERVIEW");
    expect(where.status).toEqual({ in: ["PENDING", "STARTED"] });
  });

  // Same rule as every other emailing query: invisible candidates are not
  // reachable.
  it("excludes deleted candidates", async () => {
    await autoCloseUnfinishedInterviews(NOW);

    const where = h.findMany.mock.calls[0][0].where;
    expect(where.deletedAt).toBeNull();
    expect(where.NOT).toEqual({ session: { status: "DELETED" } });
  });

  // The conditional update is the idempotency guard AND the race guard: a
  // recruiter who moves the candidate in the same minute wins.
  it("skips a candidate somebody moved first, without emailing", async () => {
    h.updateMany.mockResolvedValue({ count: 0 });

    const result = await autoCloseUnfinishedInterviews(NOW);

    expect(result.closed).toBe(0);
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.updateMany.mock.calls[0][0].where).toEqual({ id: "inv-1", stage: "INTERVIEW" });
  });

  it("moves the candidate to REJECTED and emails them", async () => {
    const result = await autoCloseUnfinishedInterviews(NOW);

    expect(h.updateMany.mock.calls[0][0].data.stage).toBe("REJECTED");
    expect(h.sendEmail).toHaveBeenCalledWith(
      "ada@example.com",
      "Ada Lovelace",
      "Verisca",
      "Backend Engineer",
      expect.objectContaining({ replyToEmail: "jobs@verisca.org" })
    );
    expect(result.closed).toBe(1);
  });

  // The recruiter's own record must never read as though they personally
  // rejected somebody whose interview they never saw.
  it("records a SYSTEM event saying why, not a recruiter one", async () => {
    await autoCloseUnfinishedInterviews(NOW);

    const event = h.recordEvent.mock.calls[0][0];
    expect(event.actorType).toBe("SYSTEM");
    expect(event.message).toMatch(/did not start the interview/i);
  });

  it("distinguishes started-but-unfinished from never-started", async () => {
    h.findMany.mockResolvedValue([invite({ status: "STARTED" })]);

    await autoCloseUnfinishedInterviews(NOW);

    expect(h.recordEvent.mock.calls[0][0].message).toMatch(/did not finish/i);
  });

  // Reverting the stage because an email bounced would put a dead row back
  // in the live pipeline — but an unsent closing message strands a real
  // person, so it has to be on the trail.
  it("keeps the candidate closed when the email fails, and says so", async () => {
    h.sendEmail.mockResolvedValue({ success: false, outcome: "FAILED" });

    const result = await autoCloseUnfinishedInterviews(NOW);

    expect(result.closed).toBe(1);
    expect(result.emailFailed).toBe(1);
    const failureEvent = h.recordEvent.mock.calls.find((c) => c[0].type === "REMINDER_FAILED");
    expect(failureEvent?.[0].message).toMatch(/have not been told/i);
  });

  it("keeps going when one candidate throws", async () => {
    h.findMany.mockResolvedValue([invite({ id: "a" }), invite({ id: "b" })]);
    h.updateMany.mockRejectedValueOnce(new Error("db blip"));

    const result = await autoCloseUnfinishedInterviews(NOW);

    expect(result.failed).toBe(1);
    expect(result.closed).toBe(1);
    expect(h.logError).toHaveBeenCalled();
  });
});

function assessment(over: Record<string, unknown> = {}) {
  const { invite: inviteOver, ...rest } = over as { invite?: Record<string, unknown> };
  return {
    id: "ca-1",
    startedAt: null,
    invite: {
      id: "inv-1",
      recruiterId: "rec-1",
      candidateName: "Ada Lovelace",
      candidateEmail: "ada@example.com",
      companyName: "Verisca",
      roleTitle: "Backend Engineer",
      ...inviteOver,
    },
    ...rest,
  };
}

describe("autoCloseUnfinishedAssessments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.assessmentFindMany.mockResolvedValue([assessment()]);
    h.updateMany.mockResolvedValue({ count: 1 });
    h.sendEmail.mockResolvedValue({ success: true, outcome: "SENT" });
    h.recordEvent.mockResolvedValue(undefined);
  });

  // Which column is the deadline depends on how far they got — and an
  // assessment with no `dueAt` has no deadline anybody ever told the
  // candidate, so it must not be swept at all.
  it("uses dueAt for an unstarted attempt and attemptEndsAt for a started one", async () => {
    await autoCloseUnfinishedAssessments(NOW);

    const where = h.assessmentFindMany.mock.calls[0][0].where;
    const cutoff = new Date(NOW.getTime() - AUTO_CLOSE_GRACE_MS);
    expect(where.status).toEqual({ in: ["SENT", "STARTED"] });
    expect(where.OR).toEqual([
      { startedAt: null, dueAt: { lt: cutoff } },
      { startedAt: { not: null }, attemptEndsAt: { lt: cutoff } },
    ]);
  });

  // Same two rules as the interview sweep: invisible candidates are not
  // reachable, and a recruiter's decision outranks a deadline.
  it("only sweeps live, undecided candidates", async () => {
    await autoCloseUnfinishedAssessments(NOW);

    const invite = h.assessmentFindMany.mock.calls[0][0].where.invite;
    expect(invite.stage).toBe("ASSESSMENT");
    expect(invite.deletedAt).toBeNull();
    expect(invite.NOT).toEqual({ session: { status: "DELETED" } });
  });

  it("moves the candidate to REJECTED and emails the assessment wording", async () => {
    const result = await autoCloseUnfinishedAssessments(NOW);

    expect(h.updateMany.mock.calls[0][0].where).toEqual({ id: "inv-1", stage: "ASSESSMENT" });
    expect(h.updateMany.mock.calls[0][0].data.stage).toBe("REJECTED");
    expect(h.sendEmail).toHaveBeenCalledWith(
      "ada@example.com",
      "Ada Lovelace",
      "Verisca",
      "Backend Engineer",
      expect.objectContaining({ isAssessment: true, inviteId: "inv-1" })
    );
    expect(result.closed).toBe(1);
  });

  it("skips a candidate somebody moved first, without emailing", async () => {
    h.updateMany.mockResolvedValue({ count: 0 });

    const result = await autoCloseUnfinishedAssessments(NOW);

    expect(result.closed).toBe(0);
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("records a SYSTEM event distinguishing never-started from unsubmitted", async () => {
    await autoCloseUnfinishedAssessments(NOW);
    const first = h.recordEvent.mock.calls[0][0];
    expect(first.actorType).toBe("SYSTEM");
    expect(first.message).toMatch(/did not start the assessment/i);

    vi.clearAllMocks();
    h.assessmentFindMany.mockResolvedValue([assessment({ startedAt: NOW })]);
    h.updateMany.mockResolvedValue({ count: 1 });
    h.sendEmail.mockResolvedValue({ success: true, outcome: "SENT" });

    await autoCloseUnfinishedAssessments(NOW);
    expect(h.recordEvent.mock.calls[0][0].message).toMatch(/did not submit/i);
  });

  it("keeps the candidate closed when the email fails, and says so", async () => {
    h.sendEmail.mockResolvedValue({ success: false, outcome: "FAILED" });

    const result = await autoCloseUnfinishedAssessments(NOW);

    expect(result.closed).toBe(1);
    expect(result.emailFailed).toBe(1);
    const failureEvent = h.recordEvent.mock.calls.find((c) => c[0].type === "REMINDER_FAILED");
    expect(failureEvent?.[0].message).toMatch(/have not been told/i);
  });

  it("keeps going when one candidate throws", async () => {
    h.assessmentFindMany.mockResolvedValue([
      assessment({ id: "a", invite: { id: "inv-a" } }),
      assessment({ id: "b", invite: { id: "inv-b" } }),
    ]);
    h.updateMany.mockRejectedValueOnce(new Error("db blip"));

    const result = await autoCloseUnfinishedAssessments(NOW);

    expect(result.failed).toBe(1);
    expect(result.closed).toBe(1);
    expect(h.logError).toHaveBeenCalled();
  });
});
