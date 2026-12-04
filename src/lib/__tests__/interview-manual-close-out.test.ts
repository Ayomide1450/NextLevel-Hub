import { describe, it, expect, beforeEach, vi } from "vitest";

const h = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  count: vi.fn(),
  updateMany: vi.fn(),
  sendEmail: vi.fn(),
  recordEvent: vi.fn(),
  resolveSender: vi.fn(async () => ({ replyTo: "jobs@verisca.org", logoUrl: null })),
  logError: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    interviewInvite: {
      findMany: h.findMany,
      findFirst: h.findFirst,
      count: h.count,
      updateMany: h.updateMany,
    },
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
  countExpiredCloseable,
  closeOutExpiredInvites,
  closeOutOneInvite,
} from "@/lib/interview-manual-close-out";

const NOW = new Date("2026-12-02T12:00:00.000Z");
const YESTERDAY = new Date("2026-12-01T12:00:00.000Z");
const TOMORROW = new Date("2026-12-03T12:00:00.000Z");
const TEAM = ["rec-1", "rec-2"];
const ACTOR = { id: "rec-1", name: "Sarah Chen" };

function invite(over: Record<string, unknown> = {}) {
  return {
    id: "inv-1",
    recruiterId: "rec-1",
    candidateName: "Ada Lovelace",
    candidateEmail: "ada@example.com",
    companyName: "Verisca",
    roleTitle: "Backend Engineer",
    status: "PENDING",
    stage: "INTERVIEW",
    expiresAt: YESTERDAY,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.findMany.mockResolvedValue([invite()]);
  h.findFirst.mockResolvedValue(invite());
  h.count.mockResolvedValue(3);
  h.updateMany.mockResolvedValue({ count: 1 });
  h.sendEmail.mockResolvedValue({ success: true, outcome: "SENT" });
  h.recordEvent.mockResolvedValue(undefined);
});

describe("closeOutExpiredInvites", () => {
  // No grace period, unlike the automatic sweep: the 48 hours exist so the
  // cron can't close somebody out from under the recruiter's own Resend, and
  // a recruiter clicking the button IS the recruiter.
  it("acts on everything already expired, with no grace period", async () => {
    await closeOutExpiredInvites(TEAM, ACTOR, NOW);

    const where = h.findMany.mock.calls[0][0].where;
    expect(where.expiresAt).toEqual({ lt: NOW });
    expect(where.status).toEqual({ in: ["PENDING", "STARTED"] });
  });

  // A bulk action must never silently reject somebody who was shortlisted —
  // the recruiter has not read nine names.
  it("only touches undecided candidates, and only visible ones", async () => {
    await closeOutExpiredInvites(TEAM, ACTOR, NOW);

    const where = h.findMany.mock.calls[0][0].where;
    expect(where.stage).toBe("INTERVIEW");
    expect(where.recruiterId).toEqual({ in: TEAM });
    expect(where.deletedAt).toBeNull();
    expect(where.NOT).toEqual({ session: { status: "DELETED" } });
  });

  // The number the recruiter approves has to be produced by the rules that
  // then act, or the preview can disagree with the outcome.
  it("counts with exactly the same filter it acts on", async () => {
    await countExpiredCloseable(TEAM, NOW);
    await closeOutExpiredInvites(TEAM, ACTOR, NOW);

    expect(h.count.mock.calls[0][0].where).toEqual(h.findMany.mock.calls[0][0].where);
  });

  it("moves the candidate to REJECTED and emails them", async () => {
    const result = await closeOutExpiredInvites(TEAM, ACTOR, NOW);

    expect(h.updateMany.mock.calls[0][0].where).toEqual({ id: "inv-1", stage: "INTERVIEW" });
    expect(h.updateMany.mock.calls[0][0].data.stage).toBe("REJECTED");
    expect(h.sendEmail).toHaveBeenCalledWith(
      "ada@example.com",
      "Ada Lovelace",
      "Verisca",
      "Backend Engineer",
      expect.objectContaining({ inviteId: "inv-1" })
    );
    expect(result).toMatchObject({ closed: 1, emailFailed: 0, alreadyMoved: 0, failed: 0 });
  });

  // The trail has to distinguish "the cron closed them" from "Sarah closed
  // them" — the whole reason the event log exists.
  it("records the close-out against the recruiter, by name", async () => {
    await closeOutExpiredInvites(TEAM, ACTOR, NOW);

    const event = h.recordEvent.mock.calls[0][0];
    expect(event.actorType).toBe("RECRUITER");
    expect(event.actorId).toBe("rec-1");
    expect(event.message).toContain("Sarah Chen");
    expect(event.message).toMatch(/did not start the interview/i);
    expect(h.updateMany.mock.calls[0][0].data.stageUpdatedBy).toBe("rec-1");
  });

  it("distinguishes started-but-unfinished from never-started", async () => {
    h.findMany.mockResolvedValue([invite({ status: "STARTED" })]);

    await closeOutExpiredInvites(TEAM, ACTOR, NOW);

    expect(h.recordEvent.mock.calls[0][0].message).toMatch(/did not finish/i);
  });

  // A recruiter who decided in the same minute wins, and crucially the
  // candidate is not emailed.
  it("reports a candidate somebody decided first without emailing them", async () => {
    h.updateMany.mockResolvedValue({ count: 0 });

    const result = await closeOutExpiredInvites(TEAM, ACTOR, NOW);

    expect(result).toMatchObject({ closed: 0, alreadyMoved: 1 });
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  // A DUPLICATE means the provider already has this exact closing message for
  // this invite, so the candidate HAS been told. Reporting it as a failure is
  // the mistake the reminder feature already made once.
  it("does not call an already-delivered closing email a failure", async () => {
    h.sendEmail.mockResolvedValue({ success: false, outcome: "DUPLICATE" });

    const result = await closeOutExpiredInvites(TEAM, ACTOR, NOW);

    expect(result).toMatchObject({ closed: 1, emailFailed: 0 });
    expect(h.recordEvent.mock.calls.some((c) => c[0].type === "REMINDER_FAILED")).toBe(false);
  });

  it("keeps the candidate closed when the email fails, and says so", async () => {
    h.sendEmail.mockResolvedValue({ success: false, outcome: "FAILED" });

    const result = await closeOutExpiredInvites(TEAM, ACTOR, NOW);

    expect(result).toMatchObject({ closed: 1, emailFailed: 1 });
    const failure = h.recordEvent.mock.calls.find((c) => c[0].type === "REMINDER_FAILED");
    expect(failure?.[0].message).toMatch(/have not been told/i);
    expect(failure?.[0].actorType).toBe("RECRUITER");
  });

  it("keeps going when one candidate throws", async () => {
    h.findMany.mockResolvedValue([invite({ id: "a" }), invite({ id: "b" })]);
    h.updateMany.mockRejectedValueOnce(new Error("db blip"));

    const result = await closeOutExpiredInvites(TEAM, ACTOR, NOW);

    expect(result).toMatchObject({ closed: 1, failed: 1 });
    expect(h.logError).toHaveBeenCalled();
  });
});

describe("closeOutOneInvite", () => {
  it("closes one named candidate and reports their name back", async () => {
    const result = await closeOutOneInvite("inv-1", TEAM, ACTOR, NOW);

    expect(result).toEqual({ ok: true, outcome: "CLOSED", candidateName: "Ada Lovelace" });
  });

  // The individual button is the deliberate decision, so unlike the batch it
  // is not restricted to the default stage — but it still must not re-close
  // a closed candidate, hence the conditional guard rather than no guard.
  it("is allowed from a non-default stage, but never from a final one", async () => {
    h.findFirst.mockResolvedValue(invite({ stage: "SHORTLISTED" }));
    const allowed = await closeOutOneInvite("inv-1", TEAM, ACTOR, NOW);
    expect(allowed.ok).toBe(true);
    expect(h.updateMany.mock.calls[0][0].where).toEqual({
      id: "inv-1",
      stage: { notIn: ["REJECTED", "ACCEPTED"] },
    });

    h.findFirst.mockResolvedValue(invite({ stage: "REJECTED" }));
    expect(await closeOutOneInvite("inv-1", TEAM, ACTOR, NOW)).toEqual({
      ok: false,
      reason: "ALREADY_DECIDED",
    });
  });

  // This email says "we did not receive a completed submission". Sending it
  // to somebody who completed theirs is a lie told to a real person, and it
  // is the one thing here with no recovery.
  it("refuses a candidate who completed their interview", async () => {
    h.findFirst.mockResolvedValue(invite({ status: "COMPLETED" }));

    expect(await closeOutOneInvite("inv-1", TEAM, ACTOR, NOW)).toEqual({
      ok: false,
      reason: "COMPLETED",
    });
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  // Revoked is our withdrawal, not their no-show.
  it("refuses a revoked invite", async () => {
    h.findFirst.mockResolvedValue(invite({ status: "REVOKED" }));

    expect(await closeOutOneInvite("inv-1", TEAM, ACTOR, NOW)).toEqual({
      ok: false,
      reason: "REVOKED",
    });
  });

  // Their link still works; telling them the window closed would be false.
  it("refuses an invite that hasn't expired yet", async () => {
    h.findFirst.mockResolvedValue(invite({ expiresAt: TOMORROW }));

    expect(await closeOutOneInvite("inv-1", TEAM, ACTOR, NOW)).toEqual({
      ok: false,
      reason: "NOT_EXPIRED",
    });
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  // Scoped to the team AND to live rows: a candidate the recruiter can't see
  // is a candidate nothing may email on their behalf.
  it("looks the candidate up within the workspace and the live scope only", async () => {
    await closeOutOneInvite("inv-1", TEAM, ACTOR, NOW);

    const where = h.findFirst.mock.calls[0][0].where;
    expect(where.recruiterId).toEqual({ in: TEAM });
    expect(where.deletedAt).toBeNull();
    expect(where.NOT).toEqual({ session: { status: "DELETED" } });
  });

  it("reports a candidate it cannot find", async () => {
    h.findFirst.mockResolvedValue(null);

    expect(await closeOutOneInvite("inv-1", TEAM, ACTOR, NOW)).toEqual({
      ok: false,
      reason: "NOT_FOUND",
    });
  });

  it("tells the recruiter when the candidate was closed but not emailed", async () => {
    h.sendEmail.mockResolvedValue({ success: false, outcome: "FAILED" });

    expect(await closeOutOneInvite("inv-1", TEAM, ACTOR, NOW)).toMatchObject({
      ok: true,
      outcome: "EMAIL_FAILED",
    });
  });
});
