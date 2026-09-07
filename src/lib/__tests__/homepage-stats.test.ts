import { describe, it, expect, vi, beforeEach } from "vitest";

const mockGroupBy = vi.fn();
const mockQueryRaw = vi.fn();
const mockApplicationCount = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    opportunity: { groupBy: (...args: unknown[]) => mockGroupBy(...args) },
    application: { count: (...args: unknown[]) => mockApplicationCount(...args) },
    $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
  },
}));

import { computeHomepageStats, roundedCount } from "@/lib/homepage-stats";

describe("computeHomepageStats", () => {
  beforeEach(() => {
    mockGroupBy.mockReset();
    mockQueryRaw.mockReset();
    mockApplicationCount.mockReset();
  });

  it("passes the same active (PUBLISHED, not-expired) filter to the category groupBy and the country query", async () => {
    mockGroupBy.mockResolvedValue([{ category: "SCHOLARSHIP", _count: 5 }]);
    mockQueryRaw.mockResolvedValue([{ country: "Nigeria" }]);
    mockApplicationCount.mockResolvedValue(0);

    await computeHomepageStats();

    // groupBy's active filter
    const groupByArgs = mockGroupBy.mock.calls[0][0];
    expect(groupByArgs.where.status).toBe("PUBLISHED");
    expect(groupByArgs.where.OR).toEqual([{ deadline: null }, { deadline: { gte: expect.any(Date) } }]);

    // the raw country query must exclude expired opportunities too, not just PUBLISHED —
    // this is the bug: it used to only filter on status, pulling in a bigger population
    // than every other homepage stat.
    const sql = mockQueryRaw.mock.calls[0][0].join("");
    expect(sql).toContain("status = 'PUBLISHED'");
    expect(sql).toMatch(/deadline IS NULL OR deadline >= NOW\(\)/);
  });

  it("excludes non-country phrases and dedupes case/whitespace variants", async () => {
    mockGroupBy.mockResolvedValue([]);
    mockQueryRaw.mockResolvedValue([
      { country: "Nigeria" },
      { country: " nigeria " },
      { country: "Worldwide" },
      { country: "Pan-Africa" },
      { country: "Ghana" },
    ]);
    mockApplicationCount.mockResolvedValue(0);

    const stats = await computeHomepageStats();
    expect(stats.countriesCovered).toBe(2); // Nigeria + Ghana, "Worldwide"/"Pan-Africa" excluded
  });

  it("sums category counts for totalOpportunities instead of a separate count query", async () => {
    mockGroupBy.mockResolvedValue([
      { category: "SCHOLARSHIP", _count: 20 },
      { category: "FELLOWSHIP", _count: 1 },
    ]);
    mockQueryRaw.mockResolvedValue([]);
    mockApplicationCount.mockResolvedValue(4);

    const stats = await computeHomepageStats();
    expect(stats.totalOpportunities).toBe(21);
    expect(stats.applicationsTracked).toBe(4);
    expect(stats.categoryCounts).toEqual({ SCHOLARSHIP: 20, FELLOWSHIP: 1 });
  });
});

describe("roundedCount", () => {
  it("shows the exact number under 20", () => {
    expect(roundedCount(0)).toBe("0");
    expect(roundedCount(19)).toBe("19");
  });

  it("rounds down to the nearest 10 with a + once at or above 20", () => {
    expect(roundedCount(20)).toBe("20");
    expect(roundedCount(27)).toBe("20+");
    expect(roundedCount(29)).toBe("20+");
  });

  it("rounds down to the nearest 100 with a + once at or above 1000", () => {
    expect(roundedCount(1234)).toBe("1,200+");
    expect(roundedCount(1000)).toBe("1,000");
  });
});
