import { describe, it, expect } from "vitest";
import { formatSalaryRange } from "@/lib/salary";

describe("formatSalaryRange", () => {
  it("returns null when neither bound is set", () => {
    expect(formatSalaryRange({ salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null })).toBeNull();
  });

  it("formats a full range with currency and period", () => {
    expect(formatSalaryRange({ salaryMin: 50000, salaryMax: 70000, salaryCurrency: "USD", salaryPeriod: "YEAR" })).toBe("$50,000–$70,000/year");
  });

  it("defaults to $ when no currency is given", () => {
    expect(formatSalaryRange({ salaryMin: 1000, salaryMax: 2000, salaryCurrency: null, salaryPeriod: null })).toBe("$1,000–$2,000");
  });

  it("falls back to the raw code for an unrecognized currency", () => {
    expect(formatSalaryRange({ salaryMin: 100, salaryMax: null, salaryCurrency: "JPY", salaryPeriod: "MONTH" })).toBe("JPY 100/month");
  });

  it("shows a single value with a + when only min is set", () => {
    expect(formatSalaryRange({ salaryMin: 5000, salaryMax: null, salaryCurrency: "NGN", salaryPeriod: "MONTH" })).toBe("₦5,000/month");
  });

  it("shows a single value when min equals max", () => {
    expect(formatSalaryRange({ salaryMin: 4000, salaryMax: 4000, salaryCurrency: "GBP", salaryPeriod: "HOUR" })).toBe("£4,000/hour");
  });
});
