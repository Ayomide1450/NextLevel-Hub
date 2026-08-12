import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    adminInvite: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import { createAdminInvite, isValidUnusedInvite, consumeAdminInvite } from "@/lib/admin-invite";

const mockedCreate = prisma.adminInvite.create as unknown as ReturnType<typeof vi.fn>;
const mockedFindUnique = prisma.adminInvite.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedUpdateMany = prisma.adminInvite.updateMany as unknown as ReturnType<typeof vi.fn>;

describe("createAdminInvite", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lowercases the email and generates a token/expiry", async () => {
    mockedCreate.mockResolvedValue({});
    const { token, expiresAt } = await createAdminInvite("Admin@Example.com", "admin-1");
    expect(token).toBeTruthy();
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(mockedCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ email: "admin@example.com", createdByAdminId: "admin-1", token }) })
    );
  });
});

describe("isValidUnusedInvite", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns false for an empty token without hitting the database", async () => {
    expect(await isValidUnusedInvite("")).toBe(false);
    expect(mockedFindUnique).not.toHaveBeenCalled();
  });

  it("returns false when no matching invite exists", async () => {
    mockedFindUnique.mockResolvedValue(null);
    expect(await isValidUnusedInvite("tok")).toBe(false);
  });

  it("returns false for an already-used invite", async () => {
    mockedFindUnique.mockResolvedValue({ usedAt: new Date(), expiresAt: new Date(Date.now() + 100000) });
    expect(await isValidUnusedInvite("tok")).toBe(false);
  });

  it("returns false for an expired invite", async () => {
    mockedFindUnique.mockResolvedValue({ usedAt: null, expiresAt: new Date(Date.now() - 1000) });
    expect(await isValidUnusedInvite("tok")).toBe(false);
  });

  it("returns true for a valid, unused, unexpired invite", async () => {
    mockedFindUnique.mockResolvedValue({ usedAt: null, expiresAt: new Date(Date.now() + 100000) });
    expect(await isValidUnusedInvite("tok")).toBe(true);
  });
});

describe("consumeAdminInvite", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects when the invite's email doesn't match the account that just logged in", async () => {
    mockedFindUnique.mockResolvedValue({ id: "inv-1", email: "someone-else@example.com", usedAt: null, expiresAt: new Date(Date.now() + 100000) });
    const result = await consumeAdminInvite("tok", "admin@example.com");
    expect(result).toBe(false);
    expect(mockedUpdateMany).not.toHaveBeenCalled();
  });

  it("rejects an already-used invite even with a matching email", async () => {
    mockedFindUnique.mockResolvedValue({ id: "inv-1", email: "admin@example.com", usedAt: new Date(), expiresAt: new Date(Date.now() + 100000) });
    expect(await consumeAdminInvite("tok", "admin@example.com")).toBe(false);
  });

  it("rejects an expired invite even with a matching email", async () => {
    mockedFindUnique.mockResolvedValue({ id: "inv-1", email: "admin@example.com", usedAt: null, expiresAt: new Date(Date.now() - 1000) });
    expect(await consumeAdminInvite("tok", "admin@example.com")).toBe(false);
  });

  it("consumes a valid, matching invite exactly once (atomic claim via updateMany's usedAt:null guard)", async () => {
    mockedFindUnique.mockResolvedValue({ id: "inv-1", email: "admin@example.com", usedAt: null, expiresAt: new Date(Date.now() + 100000) });
    mockedUpdateMany.mockResolvedValue({ count: 1 });
    const result = await consumeAdminInvite("tok", "Admin@Example.com"); // case-insensitive match
    expect(result).toBe(true);
    expect(mockedUpdateMany).toHaveBeenCalledWith({ where: { id: "inv-1", usedAt: null }, data: { usedAt: expect.any(Date) } });
  });

  it("treats a lost race (another request already claimed it) as a failed consume", async () => {
    mockedFindUnique.mockResolvedValue({ id: "inv-1", email: "admin@example.com", usedAt: null, expiresAt: new Date(Date.now() + 100000) });
    mockedUpdateMany.mockResolvedValue({ count: 0 }); // someone else's updateMany won the race first
    expect(await consumeAdminInvite("tok", "admin@example.com")).toBe(false);
  });
});
