import { describe, it, expect } from "vitest";
import {
  assertValidDeletionTransition,
  buildDeletionUpdate,
  InvalidDeletionTransition,
  NEVER_LIVE_STATUSES,
} from "@/lib/deletion-workflow";

describe("assertValidDeletionTransition", () => {
  it("allows STAFF to request deletion only from PUBLISHED", () => {
    expect(() => assertValidDeletionTransition("PUBLISHED", "request")).not.toThrow();
  });

  it("blocks requesting deletion of something already mid-workflow (can't double-request)", () => {
    expect(() => assertValidDeletionTransition("PENDING_DELETION", "request")).toThrow(InvalidDeletionTransition);
    expect(() => assertValidDeletionTransition("RECOMMENDED_DELETION", "request")).toThrow(InvalidDeletionTransition);
  });

  it("allows recommending only from PENDING_DELETION — a Manager can't recommend something nobody requested", () => {
    expect(() => assertValidDeletionTransition("PENDING_DELETION", "recommend")).not.toThrow();
    expect(() => assertValidDeletionTransition("PUBLISHED", "recommend")).toThrow(InvalidDeletionTransition);
    expect(() => assertValidDeletionTransition("RECOMMENDED_DELETION", "recommend")).toThrow(InvalidDeletionTransition);
  });

  it("allows rejecting from either pending stage, but NOT from an unrelated PUBLISHED item", () => {
    expect(() => assertValidDeletionTransition("PENDING_DELETION", "reject")).not.toThrow();
    expect(() => assertValidDeletionTransition("RECOMMENDED_DELETION", "reject")).not.toThrow();
    // This is the exact gap that existed before — reject had no validation at all.
    expect(() => assertValidDeletionTransition("PUBLISHED", "reject")).toThrow(InvalidDeletionTransition);
  });

  it("allows final approval ONLY from RECOMMENDED_DELETION — a Master can't skip the Manager step", () => {
    expect(() => assertValidDeletionTransition("RECOMMENDED_DELETION", "approve")).not.toThrow();
    expect(() => assertValidDeletionTransition("PENDING_DELETION", "approve")).toThrow(InvalidDeletionTransition);
    expect(() => assertValidDeletionTransition("PUBLISHED", "approve")).toThrow(InvalidDeletionTransition);
  });

  it("blocks every action on statuses outside the workflow entirely (e.g. REJECTED submissions)", () => {
    expect(() => assertValidDeletionTransition("REJECTED", "request")).toThrow(InvalidDeletionTransition);
    expect(() => assertValidDeletionTransition("PENDING", "recommend")).toThrow(InvalidDeletionTransition);
  });
});

describe("NEVER_LIVE_STATUSES", () => {
  it("covers exactly the statuses that were never public — the ones the approval chain deliberately excludes", () => {
    // Cross-checked against assertValidDeletionTransition's own VALID_FROM
    // above: "request" only accepts PUBLISHED, and this list is every
    // status that intentionally is NOT in that set (excluding the
    // mid-workflow PENDING_DELETION/RECOMMENDED_DELETION states and DELETED
    // itself, which aren't "never live", just already handled elsewhere).
    expect(NEVER_LIVE_STATUSES).toEqual(["AI_DRAFT", "PENDING", "REJECTED"]);
    for (const status of NEVER_LIVE_STATUSES) {
      expect(() => assertValidDeletionTransition(status, "request")).toThrow(InvalidDeletionTransition);
    }
  });
});

describe("buildDeletionUpdate", () => {
  it("request: sets PENDING_DELETION and records who + when", () => {
    const update = buildDeletionUpdate("request", "admin-1");
    expect(update.status).toBe("PENDING_DELETION");
    expect(update.deletionRequestedBy).toBe("admin-1");
    expect(update.deletionRequestedAt).toBeInstanceOf(Date);
  });

  it("recommend: sets RECOMMENDED_DELETION and records who + when, independent of the requester fields", () => {
    const update = buildDeletionUpdate("recommend", "admin-2");
    expect(update.status).toBe("RECOMMENDED_DELETION");
    expect(update.deletionRecommendedBy).toBe("admin-2");
    expect(update).not.toHaveProperty("deletionRequestedBy"); // doesn't touch the requester's fields
  });

  it("reject: reverts to PUBLISHED and clears every deletion-chain field, so a re-request starts clean", () => {
    const update = buildDeletionUpdate("reject", "admin-3");
    expect(update).toEqual({
      status: "PUBLISHED",
      deletionRequestedBy: null,
      deletionRequestedAt: null,
      deletionRecommendedBy: null,
      deletionRecommendedAt: null,
    });
  });

  it("approve: returns an empty update — the caller must actually delete the row, not patch a field", () => {
    const update = buildDeletionUpdate("approve", "admin-4");
    expect(update).toEqual({});
  });
});
