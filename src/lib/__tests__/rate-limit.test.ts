import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    rateLimitEvent: { create: vi.fn(), findMany: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const mockedCreate = prisma.rateLimitEvent.create as unknown as ReturnType<typeof vi.fn>;
const mockedFindMany = prisma.rateLimitEvent.findMany as unknown as ReturnType<typeof vi.fn>;

describe("checkRateLimit", () => {
  beforeEach(() => vi.clearAllMocks());

  it("allows the request when attempts are under the limit", async () => {
    mockedCreate.mockResolvedValue({});
    mockedFindMany.mockResolvedValue([{ createdAt: new Date() }, { createdAt: new Date() }]);
    const result = await checkRateLimit("test-key", 5, 60_000);
    expect(result.allowed).toBe(true);
  });

  it("blocks the request once attempts exceed the limit", async () => {
    mockedCreate.mockResolvedValue({});
    const now = new Date();
    mockedFindMany.mockResolvedValue(Array.from({ length: 6 }, () => ({ createdAt: now })));
    const result = await checkRateLimit("test-key", 5, 60_000);
    expect(result.allowed).toBe(false);
  });

  it("always records the attempt, even when it ends up blocked (so probing right at the edge doesn't reset anything)", async () => {
    mockedCreate.mockResolvedValue({});
    mockedFindMany.mockResolvedValue(Array.from({ length: 10 }, () => ({ createdAt: new Date() })));
    await checkRateLimit("test-key", 5, 60_000);
    expect(mockedCreate).toHaveBeenCalledWith({ data: { key: "test-key" } });
  });

  it("computes a positive retryAfterMs when blocked", async () => {
    mockedCreate.mockResolvedValue({});
    const now = new Date();
    mockedFindMany.mockResolvedValue(Array.from({ length: 6 }, () => ({ createdAt: now })));
    const result = await checkRateLimit("test-key", 5, 60_000);
    expect(result.retryAfterMs).toBeGreaterThan(0);
    expect(result.retryAfterMs).toBeLessThanOrEqual(60_000);
  });
});

describe("getClientIp", () => {
  it("extracts the first IP from a comma-separated x-forwarded-for header", () => {
    const req = new Request("https://example.com", { headers: { "x-forwarded-for": "203.0.113.1, 10.0.0.1" } });
    expect(getClientIp(req)).toBe("203.0.113.1");
  });

  it("trims whitespace around the extracted IP", () => {
    const req = new Request("https://example.com", { headers: { "x-forwarded-for": "  203.0.113.1  , 10.0.0.1" } });
    expect(getClientIp(req)).toBe("203.0.113.1");
  });

  it("returns 'unknown' when the header is missing", () => {
    const req = new Request("https://example.com");
    expect(getClientIp(req)).toBe("unknown");
  });
});
