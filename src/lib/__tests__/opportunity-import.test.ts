import { describe, it, expect } from "vitest";
import { isDraftComplete, resolveCategory, normalizeTags } from "@/lib/opportunity-import";

const completeDraft = {
  title: "Chevening Scholarship",
  organization: "UK Government",
  description: "A funding opportunity for postgraduate study.",
  eligibility: "- Must be a citizen of an eligible country",
  howToApply: "- Apply online before the deadline",
  documentsNeeded: "- Passport\n- Transcript",
  benefits: "- Full tuition\n- Living stipend",
  category: "SCHOLARSHIP",
  country: null,
  remote: false,
  funding: "Fully Funded",
  applyUrl: "https://chevening.org/apply",
  tags: ["scholarship", "uk"],
};

describe("isDraftComplete", () => {
  it("accepts a draft with every required field present", () => {
    expect(isDraftComplete(completeDraft)).toBe(true);
  });

  it("rejects a draft missing eligibility", () => {
    const { eligibility: _eligibility, ...rest } = completeDraft;
    expect(isDraftComplete(rest)).toBe(false);
  });

  it("rejects a draft missing documentsNeeded", () => {
    const { documentsNeeded: _documentsNeeded, ...rest } = completeDraft;
    expect(isDraftComplete(rest)).toBe(false);
  });

  it("rejects an empty object", () => {
    expect(isDraftComplete({})).toBe(false);
  });
});

describe("resolveCategory", () => {
  it("passes through a valid category", () => {
    expect(resolveCategory("GRANT")).toBe("GRANT");
  });

  it("falls back to SCHOLARSHIP for an unrecognized category", () => {
    expect(resolveCategory("NOT_A_REAL_CATEGORY")).toBe("SCHOLARSHIP");
  });

  it("falls back to SCHOLARSHIP for undefined", () => {
    expect(resolveCategory(undefined)).toBe("SCHOLARSHIP");
  });
});

describe("normalizeTags", () => {
  it("lowercases and trims tags", () => {
    expect(normalizeTags(["  Africa ", "Fully-Funded"])).toEqual(["africa", "fully-funded"]);
  });

  it("drops empty/whitespace-only tags", () => {
    expect(normalizeTags(["valid", "   ", ""])).toEqual(["valid"]);
  });

  it("de-duplicates case-insensitively", () => {
    expect(normalizeTags(["Africa", "africa"])).toEqual(["africa"]);
  });

  it("caps at 6 tags", () => {
    expect(normalizeTags(["a", "b", "c", "d", "e", "f", "g", "h"]).length).toBe(6);
  });

  it("returns an empty array for non-array input", () => {
    expect(normalizeTags(undefined)).toEqual([]);
    expect(normalizeTags("not an array")).toEqual([]);
  });
});
