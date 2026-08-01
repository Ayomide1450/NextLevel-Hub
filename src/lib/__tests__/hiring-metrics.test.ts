import { describe, it, expect } from "vitest";
import { buildFunnel, averageTimeToHireDays } from "@/lib/hiring-metrics";

describe("buildFunnel", () => {
  it("groups applications into pipeline-stage buckets, including self-tracked statuses under Applied", () => {
    const funnel = buildFunnel([
      { status: "INTERESTED" },
      { status: "APPLIED" },
      { status: "SHORTLISTED" },
      { status: "SHORTLISTED" },
      { status: "REJECTED" },
    ]);
    expect(funnel.find((f) => f.key === "APPLIED")?.count).toBe(2);
    expect(funnel.find((f) => f.key === "SHORTLISTED")?.count).toBe(2);
    expect(funnel.find((f) => f.key === "REJECTED")?.count).toBe(1);
    expect(funnel.find((f) => f.key === "OFFER")?.count).toBe(0);
  });

  it("returns an empty-count bucket for every stage when there are no applications", () => {
    const funnel = buildFunnel([]);
    expect(funnel.every((f) => f.count === 0)).toBe(true);
    expect(funnel.length).toBeGreaterThan(0);
  });
});

describe("averageTimeToHireDays", () => {
  it("returns null when nobody has been hired yet", () => {
    expect(averageTimeToHireDays([{ createdAt: new Date(), acceptedAt: null }])).toBeNull();
    expect(averageTimeToHireDays([])).toBeNull();
  });

  it("averages days between createdAt and acceptedAt across hired applications only", () => {
    const day = 86_400_000;
    const base = new Date("2026-01-01T00:00:00.000Z");
    const result = averageTimeToHireDays([
      { createdAt: base, acceptedAt: new Date(base.getTime() + 10 * day) }, // 10 days
      { createdAt: base, acceptedAt: new Date(base.getTime() + 20 * day) }, // 20 days
      { createdAt: base, acceptedAt: null }, // not hired — excluded
    ]);
    expect(result).toBe(15);
  });
});
