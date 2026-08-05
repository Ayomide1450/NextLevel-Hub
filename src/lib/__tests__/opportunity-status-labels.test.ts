import { describe, it, expect } from "vitest";
import { opportunityStatusLabel, OPPORTUNITY_STATUS_LABELS } from "../opportunity-status-labels";

describe("opportunityStatusLabel", () => {
  it("labels every known Opportunity.status value", () => {
    expect(opportunityStatusLabel("PENDING")).toBe("In review");
    expect(opportunityStatusLabel("PUBLISHED")).toBe("Published");
    expect(opportunityStatusLabel("REJECTED")).toBe("Rejected");
    expect(opportunityStatusLabel("DELETED")).toBe("Deleted");
    expect(opportunityStatusLabel("AI_DRAFT")).toBe("AI draft");
    expect(opportunityStatusLabel("PENDING_DELETION")).toBe("Pending deletion");
    expect(opportunityStatusLabel("RECOMMENDED_DELETION")).toBe("Deletion recommended");
  });

  it("falls back to the raw value for an unmapped status rather than throwing", () => {
    expect(opportunityStatusLabel("SOMETHING_NEW")).toBe("SOMETHING_NEW");
  });

  it("covers every value actually referenced elsewhere in the codebase", () => {
    // Guards against silently losing a label if the map is ever refactored.
    expect(Object.keys(OPPORTUNITY_STATUS_LABELS).sort()).toEqual(
      ["AI_DRAFT", "DELETED", "PENDING", "PENDING_DELETION", "PUBLISHED", "RECOMMENDED_DELETION", "REJECTED"].sort()
    );
  });
});
