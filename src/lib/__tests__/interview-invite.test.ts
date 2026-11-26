import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    candidateSession: { create: vi.fn(), findUnique: vi.fn(), delete: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import {
  CANDIDATE_SESSION_COOKIE,
  MAX_CODE_ATTEMPTS,
  createCandidateSession,
  generateInviteCode,
  generateInviteToken,
  hashInviteCode,
  inviteExpiryFromNow,
  isInviteUsable,
  normalizeEmail,
  resolveCandidateSession,
  verifyInviteCode,
} from "@/lib/interview-invite";

const mockedCreate = prisma.candidateSession.create as unknown as ReturnType<typeof vi.fn>;
const mockedFindUnique = prisma.candidateSession.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedDelete = prisma.candidateSession.delete as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => vi.clearAllMocks());

describe("invite token and code generation", () => {
  it("generates a 64-char hex token", () => {
    expect(generateInviteToken()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("generates distinct tokens", () => {
    const tokens = new Set(Array.from({ length: 50 }, generateInviteToken));
    expect(tokens.size).toBe(50);
  });

  it("generates a zero-padded 6-digit code", () => {
    for (let i = 0; i < 200; i++) {
      expect(generateInviteCode()).toMatch(/^\d{6}$/);
    }
  });

  it("can produce codes with leading zeros", () => {
    // Guards the padStart: a code stored as "7" instead of "000007" would
    // fail the route's /^\d{6}$/ check and lock the candidate out of an
    // invite they were sent correctly.
    const codes = Array.from({ length: 4000 }, generateInviteCode);
    expect(codes.every((c) => c.length === 6)).toBe(true);
  });
});

describe("code hashing and verification", () => {
  it("never stores the code in plaintext", () => {
    const hash = hashInviteCode("123456");
    expect(hash).not.toContain("123456");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("accepts the correct code", () => {
    expect(verifyInviteCode("123456", hashInviteCode("123456"))).toBe(true);
  });

  it("rejects an incorrect code", () => {
    expect(verifyInviteCode("123457", hashInviteCode("123456"))).toBe(false);
  });

  it("tolerates surrounding whitespace from a pasted code", () => {
    // People paste the code out of the email with a trailing space far more
    // often than they mistype it.
    expect(verifyInviteCode("  123456 ", hashInviteCode("123456"))).toBe(true);
  });

  it("rejects without throwing when the stored hash is malformed", () => {
    // timingSafeEqual throws on a length mismatch, which would turn a
    // corrupt row into a 500 instead of a clean "wrong code".
    expect(verifyInviteCode("123456", "deadbeef")).toBe(false);
    expect(verifyInviteCode("123456", "")).toBe(false);
    expect(verifyInviteCode("123456", "not-hex-at-all")).toBe(false);
  });
});

describe("normalizeEmail", () => {
  it("lowercases and trims, so one person is one ExternalCandidate", () => {
    expect(normalizeEmail("  Ada@Example.COM ")).toBe("ada@example.com");
  });

  it("is idempotent", () => {
    expect(normalizeEmail(normalizeEmail("Ada@Example.com"))).toBe("ada@example.com");
  });
});

describe("isInviteUsable", () => {
  const future = new Date(Date.now() + 60_000);
  const past = new Date(Date.now() - 60_000);

  it("allows a pending, unexpired invite", () => {
    expect(isInviteUsable({ status: "PENDING", expiresAt: future })).toBe(true);
  });

  it("allows resuming a started invite", () => {
    expect(isInviteUsable({ status: "STARTED", expiresAt: future })).toBe(true);
  });

  it("blocks an expired invite regardless of stored status", () => {
    // Expiry is computed, not swept by a cron — a PENDING row past its
    // date must still be refused.
    expect(isInviteUsable({ status: "PENDING", expiresAt: past })).toBe(false);
    expect(isInviteUsable({ status: "STARTED", expiresAt: past })).toBe(false);
  });

  it("blocks a completed invite even while unexpired, so it can't be re-sat", () => {
    expect(isInviteUsable({ status: "COMPLETED", expiresAt: future })).toBe(false);
  });

  it("blocks a revoked invite", () => {
    expect(isInviteUsable({ status: "REVOKED", expiresAt: future })).toBe(false);
  });

  it("evaluates against the supplied clock", () => {
    const invite = { status: "PENDING", expiresAt: new Date("2026-06-01T00:00:00Z") };
    expect(isInviteUsable(invite, new Date("2026-05-31T23:59:00Z"))).toBe(true);
    expect(isInviteUsable(invite, new Date("2026-06-01T00:01:00Z"))).toBe(false);
  });
});

describe("inviteExpiryFromNow", () => {
  it("is 48 hours out, matching what the invite email promises", () => {
    // The email states "will expire in the next 48 hours" in so many words.
    // If this window changes, that copy has to change with it.
    const now = new Date("2026-06-01T00:00:00Z");
    expect(inviteExpiryFromNow(now).toISOString()).toBe("2026-06-03T00:00:00.000Z");
  });
});

describe("createCandidateSession", () => {
  it("returns the raw token but persists only its hash", async () => {
    mockedCreate.mockResolvedValue({});
    const { token, expiresAt } = await createCandidateSession("cand-1", "inv-1");

    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());

    const data = mockedCreate.mock.calls[0][0].data;
    expect(data.tokenHash).not.toBe(token);
    expect(data.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(data.externalCandidateId).toBe("cand-1");
    expect(data.inviteId).toBe("inv-1");
    // A DB dump must not be replayable as a live session.
    expect(JSON.stringify(data)).not.toContain(token);
  });
});

describe("resolveCandidateSession", () => {
  it("returns null with no cookie, without hitting the database", async () => {
    expect(await resolveCandidateSession(undefined)).toBeNull();
    expect(mockedFindUnique).not.toHaveBeenCalled();
  });

  it("returns null for an unknown token", async () => {
    mockedFindUnique.mockResolvedValue(null);
    expect(await resolveCandidateSession("a".repeat(64))).toBeNull();
  });

  it("looks the session up by hash, never by the raw token", async () => {
    mockedFindUnique.mockResolvedValue(null);
    const raw = "b".repeat(64);
    await resolveCandidateSession(raw);
    expect(mockedFindUnique.mock.calls[0][0].where.tokenHash).not.toBe(raw);
  });

  it("resolves a live session to its candidate and invite", async () => {
    mockedFindUnique.mockResolvedValue({
      id: "cs-1",
      externalCandidateId: "cand-1",
      inviteId: "inv-1",
      expiresAt: new Date(Date.now() + 60_000),
    });

    expect(await resolveCandidateSession("c".repeat(64))).toEqual({
      candidateSessionId: "cs-1",
      externalCandidateId: "cand-1",
      inviteId: "inv-1",
    });
  });

  it("rejects and deletes an expired session", async () => {
    mockedFindUnique.mockResolvedValue({
      id: "cs-expired",
      externalCandidateId: "cand-1",
      inviteId: "inv-1",
      expiresAt: new Date(Date.now() - 1),
    });
    mockedDelete.mockResolvedValue({});

    expect(await resolveCandidateSession("d".repeat(64))).toBeNull();
    expect(mockedDelete).toHaveBeenCalledWith({ where: { id: "cs-expired" } });
  });

  it("still refuses an expired session when the cleanup delete fails", async () => {
    mockedFindUnique.mockResolvedValue({
      id: "cs-expired",
      externalCandidateId: "cand-1",
      inviteId: "inv-1",
      expiresAt: new Date(Date.now() - 1),
    });
    mockedDelete.mockRejectedValue(new Error("db down"));

    // The delete is opportunistic cleanup; a failure there must not become
    // an authentication bypass or an unhandled rejection.
    expect(await resolveCandidateSession("e".repeat(64))).toBeNull();
  });
});

describe("constants", () => {
  it("uses a candidate cookie distinct from the device-id cookie", () => {
    // nlh_device_id is assigned to everyone by proxy.ts; colliding with it
    // would hand a candidate session to every visitor.
    expect(CANDIDATE_SESSION_COOKIE).toBe("nlh_candidate_sid");
    expect(CANDIDATE_SESSION_COOKIE).not.toBe("nlh_device_id");
  });

  it("caps code attempts well below the 1e6 code space", () => {
    expect(MAX_CODE_ATTEMPTS).toBeGreaterThan(3);
    expect(MAX_CODE_ATTEMPTS).toBeLessThan(20);
  });
});
