import { describe, it, expect } from "vitest";
import {
  isDraftComplete,
  resolveCategory,
  normalizeTags,
  resolveFreshness,
  resolveDeadline,
  titleSimilarity,
} from "@/lib/opportunity-import";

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
  deadline: "2027-03-30",
  freshness: "CURRENT" as const,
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

describe("resolveFreshness", () => {
  it("passes through CURRENT/EXPIRED/UNCLEAR", () => {
    expect(resolveFreshness("CURRENT")).toBe("CURRENT");
    expect(resolveFreshness("EXPIRED")).toBe("EXPIRED");
    expect(resolveFreshness("UNCLEAR")).toBe("UNCLEAR");
  });

  it("treats anything unrecognized as UNCLEAR rather than assuming current", () => {
    expect(resolveFreshness(undefined)).toBe("UNCLEAR");
    expect(resolveFreshness("OPEN")).toBe("UNCLEAR");
    expect(resolveFreshness(null)).toBe("UNCLEAR");
  });
});

describe("resolveDeadline", () => {
  it("parses a valid ISO date string", () => {
    const result = resolveDeadline("2027-03-30");
    expect(result).toBeInstanceOf(Date);
    expect(result?.getUTCFullYear()).toBe(2027);
  });

  it("returns null for an empty string", () => {
    expect(resolveDeadline("")).toBeNull();
  });

  it("returns null for a malformed date string", () => {
    expect(resolveDeadline("not a date")).toBeNull();
  });

  it("returns null for non-string input", () => {
    expect(resolveDeadline(undefined)).toBeNull();
    expect(resolveDeadline(null)).toBeNull();
  });
});

describe("titleSimilarity", () => {
  it("returns 1 for identical titles", () => {
    expect(titleSimilarity("Chevening Scholarship 2027", "Chevening Scholarship 2027")).toBe(1);
  });

  it("returns a high score for near-duplicate titles", () => {
    const score = titleSimilarity("MTN Foundation Scholarship 2026", "MTN Foundation Scholarship Program 2026");
    expect(score).toBeGreaterThan(0.6);
  });

  it("returns a low score for unrelated titles", () => {
    const score = titleSimilarity("Chevening Scholarship", "Tony Elumelu Entrepreneurship Program");
    expect(score).toBeLessThan(0.3);
  });

  it("returns 0 when either title is empty/only stopwords", () => {
    expect(titleSimilarity("", "Chevening Scholarship")).toBe(0);
    expect(titleSimilarity("the a of", "Chevening Scholarship")).toBe(0);
  });
});
