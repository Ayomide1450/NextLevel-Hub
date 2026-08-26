import { describe, it, expect } from "vitest";
import { diffOpportunityFields } from "@/lib/opportunity-change-diff";

const base = {
  deadline: "2027-03-30T00:00:00.000Z",
  eligibility: "- Must be a Nigerian citizen",
  benefits: "- Full tuition",
  description: "A postgraduate scholarship.",
  documentsNeeded: "- Passport",
  applyUrl: "https://example.com/apply",
};

describe("diffOpportunityFields", () => {
  it("returns no changes when nothing differs", () => {
    expect(diffOpportunityFields(base, base)).toEqual([]);
  });

  it("detects a changed deadline", () => {
    const changes = diffOpportunityFields(base, { ...base, deadline: "2027-04-15T00:00:00.000Z" });
    expect(changes).toHaveLength(1);
    expect(changes[0]).toEqual({ field: "deadline", oldValue: base.deadline, newValue: "2027-04-15T00:00:00.000Z" });
  });

  it("detects multiple simultaneous field changes", () => {
    const changes = diffOpportunityFields(base, { ...base, benefits: "- Full tuition\n- Living stipend", applyUrl: "https://example.com/apply-now" });
    expect(changes.map((c) => c.field).sort()).toEqual(["applyUrl", "benefits"]);
  });

  it("ignores whitespace-only differences", () => {
    const changes = diffOpportunityFields(base, { ...base, eligibility: `  ${base.eligibility}  ` });
    expect(changes).toEqual([]);
  });

  it("treats a null-to-value change as a change", () => {
    const changes = diffOpportunityFields({ ...base, deadline: null }, base);
    expect(changes).toHaveLength(1);
    expect(changes[0].field).toBe("deadline");
  });
});
