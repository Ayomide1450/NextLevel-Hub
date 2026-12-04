import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

import { LIVE_INVITE_SCOPE } from "@/lib/interview-invite-scope";

// Found in production by clicking "Remind all to start": the list showed one
// candidate, the reminder acted on eleven. The reminder query excluded only
// `deletedAt` while the list ALSO excluded invites whose session had been
// deleted, so candidates the recruiter had deleted were invisible in the UI
// and still being emailed.
//
// The rule: if a candidate is not visible in the recruiter's list, nothing
// may email them. These tests pin the shape AND pin that every query which
// reads invites in order to act on them uses the shared constant, because
// the failure mode is not a wrong filter — it is a second, correct-looking
// copy of one that quietly stops matching.

describe("LIVE_INVITE_SCOPE", () => {
  // Both shapes of deleted. The second is the one that was missed: a session
  // deleted before invite soft-deletion existed left the invite row untouched
  // and pointing at a dead session.
  it("excludes both a soft-deleted invite and a deleted session", () => {
    expect(LIVE_INVITE_SCOPE).toEqual({
      deletedAt: null,
      NOT: { session: { status: "DELETED" } },
    });
  });
});

describe("every invite query that can email uses the shared scope", () => {
  // Found by auditing outward from the original bug rather than assuming it
  // was the only instance — three of these five were separate copies of the
  // same half-correct filter, and two of them send email.
  const emailing = [
    "src/lib/interview-invite-manual-reminders.ts",
    "src/lib/interview-invite-reminders.ts",
    "src/app/api/recruiter/assessments/route.ts",
  ];
  const files = [
    ...emailing,
    "src/app/api/recruiter/interview-invites/route.ts",
  ];

  it.each(files)("%s imports LIVE_INVITE_SCOPE", (file) => {
    const src = readFileSync(join(process.cwd(), file), "utf8");
    expect(src).toContain("LIVE_INVITE_SCOPE");
  });

  // applicant-assessment-invite.ts is the one deliberate exception, recorded
  // here so nobody "fixes" it into consistency. `(recruiterId,
  // applicationId)` is unique, so a deleted row holds the key: filtering it
  // out would find nothing, fail to create, then re-read nothing, which is a
  // permanent "could not be found" for any applicant whose interview was
  // ever deleted. It revives the row instead — see reviveIfDeleted.
  it("applicant-assessment-invite revives rather than filtering", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/applicant-assessment-invite.ts"), "utf8");
    expect(src).toContain("reviveIfDeleted");
    // Checked on the IMPORT, not on the name: the function's doc comment
    // explains why it doesn't use the scope, and that explanation is worth
    // keeping.
    expect(src).not.toMatch(/import\s*\{[^}]*LIVE_INVITE_SCOPE/);
  });

  // The regression guard with teeth: a bare `deletedAt: null` inside a
  // findMany where-clause is precisely the half-correct filter that caused
  // this, so reintroducing one in these files should fail here rather than
  // in somebody's inbox.
  it.each(files)("%s does not hand-roll a deletedAt-only filter", (file) => {
    const src = readFileSync(join(process.cwd(), file), "utf8");
    const handRolled = src
      .split("\n")
      .filter((line) => /^\s*deletedAt:\s*null,?\s*$/.test(line))
      .length;
    expect(handRolled).toBe(0);
  });
});

// The manual reminder is the one a recruiter triggers by hand, and the one
// that actually sent the emails, so its query is worth asserting directly
// rather than only by grep.
describe("sendManualInviteReminders query", () => {
  const { mockFindMany } = vi.hoisted(() => ({ mockFindMany: vi.fn() }));

  beforeEach(() => {
    vi.resetModules();
    mockFindMany.mockReset();
    mockFindMany.mockResolvedValue([]);
  });

  it("asks only for invites that are visible in the recruiter's list", async () => {
    vi.doMock("@/lib/prisma", () => ({
      prisma: {
        interviewInvite: { findMany: mockFindMany, update: vi.fn(), count: vi.fn().mockResolvedValue(0) },
      },
    }));
    vi.doMock("@/lib/email", () => ({ sendInterviewInviteReminderEmail: vi.fn() }));
    vi.doMock("@/lib/interview-invite-events", () => ({ recordInviteEvent: vi.fn() }));
    vi.doMock("@/lib/error-log", () => ({ logError: vi.fn() }));
    vi.doMock("@/lib/company-sender", () => ({
      resolveCompanySender: vi.fn(),
      brandedCompanyName: (s: { companyName?: string | null }, r: string) => s.companyName?.trim() || r,
    }));

    const { sendManualInviteReminders } = await import("@/lib/interview-invite-manual-reminders");
    await sendManualInviteReminders("NOT_STARTED", ["rec-1"], { id: "rec-1", name: "Sam" });

    const where = mockFindMany.mock.calls[0][0].where;
    expect(where.deletedAt).toBeNull();
    expect(where.NOT).toEqual({ session: { status: "DELETED" } });
  });
});

// Reminding an expired PENDING invite emails somebody a link that is
// guaranteed to reject them: isInviteUsable fails on expiry, and unlike the
// STARTED case the verify route has no `resumingInProgress` escape hatch.
// The action that helps is Resend, which issues a fresh 48h link.
describe("manual reminders and expiry", () => {
  const { findMany, count } = vi.hoisted(() => ({ findMany: vi.fn(), count: vi.fn() }));

  async function run(group: "NOT_STARTED" | "IN_PROGRESS") {
    vi.resetModules();
    findMany.mockReset();
    count.mockReset();
    findMany.mockResolvedValue([]);
    count.mockResolvedValue(11);
    vi.doMock("@/lib/prisma", () => ({
      prisma: { interviewInvite: { findMany, update: vi.fn(), count } },
    }));
    vi.doMock("@/lib/email", () => ({ sendInterviewInviteReminderEmail: vi.fn() }));
    vi.doMock("@/lib/interview-invite-events", () => ({ recordInviteEvent: vi.fn() }));
    vi.doMock("@/lib/error-log", () => ({ logError: vi.fn() }));
    vi.doMock("@/lib/company-sender", () => ({
      resolveCompanySender: vi.fn(),
      brandedCompanyName: (s: { companyName?: string | null }, r: string) => s.companyName?.trim() || r,
    }));
    const mod = await import("@/lib/interview-invite-manual-reminders");
    const result = await mod.sendManualInviteReminders(group, ["rec-1"], { id: "rec-1", name: "Sam" });
    return { where: findMany.mock.calls[0][0].where, result };
  }

  it("excludes expired invites from the not-started group", async () => {
    const { where } = await run("NOT_STARTED");
    expect(where.expiresAt).toEqual({ gt: expect.any(Date) });
  });

  // A STARTED candidate really can resume after the window closes, so
  // chasing them past expiry is the entire point of this group.
  it("keeps chasing in-progress candidates past expiry", async () => {
    const { where } = await run("IN_PROGRESS");
    expect(where.expiresAt).toBeUndefined();
  });

  // Counted rather than silently dropped: "Reminded 0" with people visibly
  // waiting reads as a broken button, which this feature has already been
  // once.
  it("reports how many need a resend instead", async () => {
    const { result } = await run("NOT_STARTED");
    expect(result.expiredNeedsResend).toBe(11);
  });

  it("does not count expired for the in-progress group", async () => {
    const { result } = await run("IN_PROGRESS");
    expect(result.expiredNeedsResend).toBe(0);
    expect(count).not.toHaveBeenCalled();
  });
});
