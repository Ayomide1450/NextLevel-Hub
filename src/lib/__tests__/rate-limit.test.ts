import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    rateLimitEvent: { create: vi.fn(), count: vi.fn(), findFirst: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const mockedCreate = prisma.rateLimitEvent.create as unknown as ReturnType<typeof vi.fn>;
const mockedCount = prisma.rateLimitEvent.count as unknown as ReturnType<typeof vi.fn>;
const mockedFindFirst = prisma.rateLimitEvent.findFirst as unknown as ReturnType<typeof vi.fn>;

describe("checkRateLimit", () => {
  beforeEach(() => vi.clearAllMocks());

  it("allows the request when attempts are under the limit", async () => {
    mockedCreate.mockResolvedValue({});
    mockedCount.mockResolvedValue(2);
    const result = await checkRateLimit("test-key", 5, 60_000);
    expect(result.allowed).toBe(true);
    expect(mockedFindFirst).not.toHaveBeenCalled();
  });

  it("blocks the request once attempts exceed the limit", async () => {
    mockedCreate.mockResolvedValue({});
    const now = new Date();
    mockedCount.mockResolvedValue(6);
    mockedFindFirst.mockResolvedValue({ createdAt: now });
    const result = await checkRateLimit("test-key", 5, 60_000);
    expect(result.allowed).toBe(false);
  });

  it("always records the attempt, even when it ends up blocked (so probing right at the edge doesn't reset anything)", async () => {
    mockedCreate.mockResolvedValue({});
    mockedCount.mockResolvedValue(10);
    mockedFindFirst.mockResolvedValue({ createdAt: new Date() });
    await checkRateLimit("test-key", 5, 60_000);
    expect(mockedCreate).toHaveBeenCalledWith({ data: { key: "test-key" } });
  });

  it("computes a positive retryAfterMs when blocked", async () => {
    mockedCreate.mockResolvedValue({});
    const now = new Date();
    mockedCount.mockResolvedValue(6);
    mockedFindFirst.mockResolvedValue({ createdAt: now });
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

  // Cloudflare sits in front of Vercel for this app's domain — see this
  // function's own comment for why cf-connecting-ip has to win. Without
  // this precedence, every visitor's apparent IP resolves to Cloudflare's
  // own edge PoP instead of the real client (the reported bug: every
  // login-location alert said "Netherlands" regardless of where the real
  // user actually was).
  it("prefers cf-connecting-ip over x-forwarded-for when both are present", () => {
    const req = new Request("https://example.com", {
      headers: { "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": "172.64.0.1, 10.0.0.1" },
    });
    expect(getClientIp(req)).toBe("198.51.100.7");
  });

  it("falls back to x-forwarded-for when cf-connecting-ip is absent", () => {
    const req = new Request("https://example.com", { headers: { "x-forwarded-for": "203.0.113.1" } });
    expect(getClientIp(req)).toBe("203.0.113.1");
  });
});
