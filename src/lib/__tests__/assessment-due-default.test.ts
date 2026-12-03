import { describe, it, expect } from "vitest";
import { DEFAULT_ASSESSMENT_DUE_MS, defaultAssessmentDueAt } from "@/lib/assessment-attempt";

/**
 * Pins the 48-hour default rather than the arithmetic, because the number is
 * the decision.
 *
 * An assessment with no `dueAt` was worse than it looked: it sat open
 * forever, AND it was invisible to `autoCloseUnfinishedAssessments`, which
 * refuses to close anybody out against a date nobody gave them. A recruiter
 * who left the field blank therefore got a candidate who could neither be
 * chased nor closed — the pipeline leaked them silently.
 */
describe("the default assessment start-by deadline", () => {
  it("is 48 hours, matching the interview invite's own TTL", () => {
    expect(DEFAULT_ASSESSMENT_DUE_MS).toBe(48 * 60 * 60 * 1000);
  });

  it("is computed forward from the given moment", () => {
    const now = new Date("2026-12-03T09:00:00.000Z");
    expect(defaultAssessmentDueAt(now).toISOString()).toBe("2026-12-05T09:00:00.000Z");
  });

  // The invite email quotes the stored dueAt, so the copy follows this
  // automatically — but the interview invite's "48 hours" is a separate
  // literal in interview-invite.ts. They are intentionally the same figure.
  it("is long enough to survive being invited on a Friday evening", () => {
    expect(DEFAULT_ASSESSMENT_DUE_MS).toBeGreaterThanOrEqual(24 * 60 * 60 * 1000);
  });
});
