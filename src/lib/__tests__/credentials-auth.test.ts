import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    adminUser: { findUnique: vi.fn() },
  },
}));
vi.mock("bcryptjs", () => ({
  default: { compare: vi.fn() },
}));

import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { verifyUserCredentials, verifyAdminCredentials, EmailNotVerified } from "@/lib/credentials-auth";

const mockedFindUniqueUser = prisma.user.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedFindUniqueAdmin = prisma.adminUser.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedCompare = bcrypt.compare as unknown as ReturnType<typeof vi.fn>;

describe("verifyUserCredentials", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns null for an email with no account (never reveals this to the caller)", async () => {
    mockedFindUniqueUser.mockResolvedValue(null);
    const result = await verifyUserCredentials("nobody@example.com", "whatever");
    expect(result).toBeNull();
    // Must not even attempt a bcrypt compare against nothing.
    expect(mockedCompare).not.toHaveBeenCalled();
  });

  it("returns null for an OAuth-only account (no passwordHash) rather than crashing on bcrypt.compare(null)", async () => {
    mockedFindUniqueUser.mockResolvedValue({ id: "u1", email: "a@b.com", passwordHash: null, emailVerified: new Date() });
    const result = await verifyUserCredentials("a@b.com", "somepassword");
    expect(result).toBeNull();
    expect(mockedCompare).not.toHaveBeenCalled();
  });

  it("returns null for a wrong password", async () => {
    mockedFindUniqueUser.mockResolvedValue({ id: "u1", email: "a@b.com", passwordHash: "hash", emailVerified: new Date() });
    mockedCompare.mockResolvedValue(false);
    const result = await verifyUserCredentials("a@b.com", "wrongpassword");
    expect(result).toBeNull();
  });

  it("throws EmailNotVerified for correct credentials on an unverified account", async () => {
    mockedFindUniqueUser.mockResolvedValue({
      id: "u1", email: "a@b.com", name: "A", image: null, role: "USER", passwordHash: "hash", emailVerified: null,
    });
    mockedCompare.mockResolvedValue(true);
    await expect(verifyUserCredentials("a@b.com", "correct")).rejects.toThrow(EmailNotVerified);
  });

  it("returns the user for correct, verified credentials", async () => {
    mockedFindUniqueUser.mockResolvedValue({
      id: "u1", email: "a@b.com", name: "A", image: null, role: "USER", passwordHash: "hash", emailVerified: new Date(),
    });
    mockedCompare.mockResolvedValue(true);
    const result = await verifyUserCredentials("a@b.com", "correct");
    expect(result).toEqual({ id: "u1", email: "a@b.com", name: "A", image: null, role: "USER" });
  });

  it("normalizes email case before the lookup — Amy@X.com and amy@x.com must hit the same account", async () => {
    mockedFindUniqueUser.mockResolvedValue(null);
    await verifyUserCredentials("Amy@Example.COM", "pw");
    expect(mockedFindUniqueUser).toHaveBeenCalledWith({ where: { email: "amy@example.com" } });
  });
});

describe("verifyAdminCredentials", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns null for an unknown admin email", async () => {
    mockedFindUniqueAdmin.mockResolvedValue(null);
    const result = await verifyAdminCredentials("nobody@example.com", "whatever");
    expect(result).toBeNull();
  });

  it("returns null for a wrong password", async () => {
    mockedFindUniqueAdmin.mockResolvedValue({ id: "a1", email: "boss@x.com", name: "Boss", role: "MASTER", passwordHash: "hash" });
    mockedCompare.mockResolvedValue(false);
    const result = await verifyAdminCredentials("boss@x.com", "wrong");
    expect(result).toBeNull();
  });

  it("returns the admin for correct credentials, with no email-verification concept at all", async () => {
    mockedFindUniqueAdmin.mockResolvedValue({ id: "a1", email: "boss@x.com", name: "Boss", role: "MASTER", passwordHash: "hash" });
    mockedCompare.mockResolvedValue(true);
    const result = await verifyAdminCredentials("boss@x.com", "correct");
    expect(result).toEqual({ id: "a1", email: "boss@x.com", name: "Boss", role: "MASTER" });
  });

  it("checks the AdminUser table, never the User table — these must stay fully separate", async () => {
    mockedFindUniqueAdmin.mockResolvedValue({ id: "a1", email: "boss@x.com", name: "Boss", role: "STAFF", passwordHash: "hash" });
    mockedCompare.mockResolvedValue(true);
    await verifyAdminCredentials("boss@x.com", "correct");
    expect(mockedFindUniqueUser).not.toHaveBeenCalled();
  });
});
