import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the Prisma client entirely — these are unit tests for the rate-limit
// LOGIC (does the math/gating behave correctly), not integration tests
// against a real database. Keeps them fast and runnable with no DB connection.
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    usageEvent: { count: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import { getUsageStatus, LIMITS, VOICE_INTERVIEW_WINDOW_MS } from "@/lib/usage";

const mockedFindUniqueUser = prisma.user.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedCountEvents = prisma.usageEvent.count as unknown as ReturnType<typeof vi.fn>;
const mockedFindFirstEvent = prisma.usageEvent.findFirst as unknown as ReturnType<typeof vi.fn>;

describe("getUsageStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("gives unlimited access to a PREMIUM-role user without checking event history", async () => {
    mockedFindUniqueUser.mockResolvedValue({ role: "PREMIUM", premiumUntil: null });

    const status = await getUsageStatus("user-1", "RESUME_ANALYSIS");

    expect(status.allowed).toBe(true);
    expect(status.remaining).toBe(LIMITS.RESUME_ANALYSIS);
    // The whole point of the early-return for premium users is to skip this query entirely.
    expect(mockedCountEvents).not.toHaveBeenCalled();
  });

  it("gives unlimited access when premiumUntil is in the future, even with role USER", async () => {
    const future = new Date(Date.now() + 24 * 60 * 60 * 1000);
    mockedFindUniqueUser.mockResolvedValue({ role: "USER", premiumUntil: future });

    const status = await getUsageStatus("user-2", "COACH_MESSAGE");

    expect(status.allowed).toBe(true);
  });

  it("does NOT give unlimited access when premiumUntil is in the past (expired)", async () => {
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
    mockedFindUniqueUser.mockResolvedValue({ role: "USER", premiumUntil: past });
    mockedCountEvents.mockResolvedValue(0);

    const status = await getUsageStatus("user-3", "COACH_MESSAGE");

    // Falls through to the normal free-plan counting path instead of short-circuiting.
    expect(mockedCountEvents).toHaveBeenCalled();
    expect(status.limit).toBe(LIMITS.COACH_MESSAGE);
  });

  it("allows a free user under the limit", async () => {
    mockedFindUniqueUser.mockResolvedValue({ role: "USER", premiumUntil: null });
    const used = LIMITS.COACH_MESSAGE - 1; // one short of the limit, whatever it currently is
    mockedCountEvents.mockResolvedValue(used);
    mockedFindFirstEvent.mockResolvedValue({ createdAt: new Date() });

    const status = await getUsageStatus("user-4", "COACH_MESSAGE");

    expect(status.used).toBe(used);
    expect(status.allowed).toBe(true);
    expect(status.remaining).toBe(1);
  });

  it("blocks a free user who has hit the limit exactly", async () => {
    mockedFindUniqueUser.mockResolvedValue({ role: "USER", premiumUntil: null });
    mockedCountEvents.mockResolvedValue(LIMITS.RESUME_ANALYSIS);
    mockedFindFirstEvent.mockResolvedValue({ createdAt: new Date() });

    const status = await getUsageStatus("user-5", "RESUME_ANALYSIS");

    expect(status.used).toBe(LIMITS.RESUME_ANALYSIS);
    expect(status.allowed).toBe(false);
    expect(status.remaining).toBe(0);
  });

  it("only counts events within the rolling 24h window (relies on the DB query's `gte` filter, verifies the call shape)", async () => {
    mockedFindUniqueUser.mockResolvedValue({ role: "USER", premiumUntil: null });
    mockedCountEvents.mockResolvedValue(0);

    await getUsageStatus("user-6", "COACH_MESSAGE");

    const callArgs = mockedCountEvents.mock.calls[0][0];
    expect(callArgs.where.userId).toBe("user-6");
    expect(callArgs.where.type).toBe("COACH_MESSAGE");
    expect(callArgs.where.createdAt.gte).toBeInstanceOf(Date);
    // No events in the window — the oldest-row lookup shouldn't fire at all.
    expect(mockedFindFirstEvent).not.toHaveBeenCalled();
  });

  it("uses the 7-day rolling window for VOICE_INTERVIEW instead of the 24h default", async () => {
    mockedFindUniqueUser.mockResolvedValue({ role: "USER", premiumUntil: null });
    mockedCountEvents.mockResolvedValue(0);

    const before = Date.now();
    await getUsageStatus("user-7", "VOICE_INTERVIEW");
    const after = Date.now();

    const since = mockedCountEvents.mock.calls[0][0].where.createdAt.gte as Date;
    // `since` should be ~7 days before "now" (within the before/after call window), not ~24h before.
    expect(since.getTime()).toBeGreaterThanOrEqual(before - VOICE_INTERVIEW_WINDOW_MS - 5);
    expect(since.getTime()).toBeLessThanOrEqual(after - VOICE_INTERVIEW_WINDOW_MS + 5);
    expect(VOICE_INTERVIEW_WINDOW_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("VOICE_INTERVIEW's resetsAt reflects the 7-day window, not 24h", async () => {
    mockedFindUniqueUser.mockResolvedValue({ role: "USER", premiumUntil: null });
    const oldestEventAt = new Date();
    mockedCountEvents.mockResolvedValue(1);
    mockedFindFirstEvent.mockResolvedValue({ createdAt: oldestEventAt });

    const status = await getUsageStatus("user-8", "VOICE_INTERVIEW");

    expect(status.resetsAt).not.toBeNull();
    expect(status.resetsAt!.getTime()).toBe(oldestEventAt.getTime() + VOICE_INTERVIEW_WINDOW_MS);
  });

  it("gives unlimited VOICE_INTERVIEW access to a PREMIUM-role user, same bypass as every other type", async () => {
    mockedFindUniqueUser.mockResolvedValue({ role: "PREMIUM", premiumUntil: null });

    const status = await getUsageStatus("user-9", "VOICE_INTERVIEW");

    expect(status.allowed).toBe(true);
    expect(status.remaining).toBe(LIMITS.VOICE_INTERVIEW);
    expect(mockedCountEvents).not.toHaveBeenCalled();
  });
});
