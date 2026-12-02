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
  const files = [
    "src/lib/interview-invite-manual-reminders.ts",
    "src/lib/interview-invite-reminders.ts",
    "src/app/api/recruiter/interview-invites/route.ts",
  ];

  it.each(files)("%s imports LIVE_INVITE_SCOPE", (file) => {
    const src = readFileSync(join(process.cwd(), file), "utf8");
    expect(src).toContain("LIVE_INVITE_SCOPE");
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
      prisma: { interviewInvite: { findMany: mockFindMany, update: vi.fn() } },
    }));
    vi.doMock("@/lib/email", () => ({ sendInterviewInviteReminderEmail: vi.fn() }));
    vi.doMock("@/lib/interview-invite-events", () => ({ recordInviteEvent: vi.fn() }));
    vi.doMock("@/lib/error-log", () => ({ logError: vi.fn() }));
    vi.doMock("@/lib/company-sender", () => ({ resolveCompanySender: vi.fn() }));

    const { sendManualInviteReminders } = await import("@/lib/interview-invite-manual-reminders");
    await sendManualInviteReminders("NOT_STARTED", ["rec-1"], { id: "rec-1", name: "Sam" });

    const where = mockFindMany.mock.calls[0][0].where;
    expect(where.deletedAt).toBeNull();
    expect(where.NOT).toEqual({ session: { status: "DELETED" } });
  });
});
