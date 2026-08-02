import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn() },
    adminUser: { findUnique: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("bcryptjs", () => ({
  default: { compare: vi.fn() },
}));

import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import {
  verifyUserCredentials,
  verifyAdminCredentials,
  EmailNotVerified,
  AccountLocked,
  AccountSuspended,
  PasswordResetRequired,
} from "@/lib/credentials-auth";

const mockedFindUniqueUser = prisma.user.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedUpdateUser = prisma.user.update as unknown as ReturnType<typeof vi.fn>;
const mockedFindUniqueAdmin = prisma.adminUser.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedUpdateAdmin = prisma.adminUser.update as unknown as ReturnType<typeof vi.fn>;
const mockedCompare = bcrypt.compare as unknown as ReturnType<typeof vi.fn>;

// Baseline fixture with every field verifyAdminCredentials now reads.
function baseAdmin(overrides: Record<string, unknown> = {}) {
  return {
    id: "a1",
    email: "boss@x.com",
    name: "Boss",
    role: "MASTER",
    passwordHash: "hash",
    failedLoginCount: 0,
    lockoutCount: 0,
    lockedUntil: null,
    suspended: false,
    ...overrides,
  };
}

// Baseline fixture with every field verifyUserCredentials now reads —
// individual tests override only what they need to differ.
function baseUser(overrides: Record<string, unknown> = {}) {
  return {
    id: "u1",
    email: "a@b.com",
    name: "A",
    image: null,
    role: "USER",
    passwordHash: "hash",
    emailVerified: new Date(),
    sessionVersion: 0,
    failedLoginCount: 0,
    lockedUntil: null,
    suspended: false,
    forcePasswordReset: false,
    ...overrides,
  };
}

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
    mockedFindUniqueUser.mockResolvedValue(baseUser({ passwordHash: null }));
    const result = await verifyUserCredentials("a@b.com", "somepassword");
    expect(result).toBeNull();
    expect(mockedCompare).not.toHaveBeenCalled();
  });

  it("returns null for a wrong password", async () => {
    mockedFindUniqueUser.mockResolvedValue(baseUser());
    mockedCompare.mockResolvedValue(false);
    const result = await verifyUserCredentials("a@b.com", "wrongpassword");
    expect(result).toBeNull();
  });

  it("throws EmailNotVerified for correct credentials on an unverified account", async () => {
    mockedFindUniqueUser.mockResolvedValue(baseUser({ emailVerified: null }));
    mockedCompare.mockResolvedValue(true);
    await expect(verifyUserCredentials("a@b.com", "correct")).rejects.toThrow(EmailNotVerified);
  });

  it("returns the user (with sessionVersion) for correct, verified credentials", async () => {
    mockedFindUniqueUser.mockResolvedValue(baseUser());
    mockedCompare.mockResolvedValue(true);
    const result = await verifyUserCredentials("a@b.com", "correct");
    expect(result).toEqual({ id: "u1", email: "a@b.com", name: "A", image: null, role: "USER", sessionVersion: 0 });
  });

  it("normalizes email case before the lookup — Amy@X.com and amy@x.com must hit the same account", async () => {
    mockedFindUniqueUser.mockResolvedValue(null);
    await verifyUserCredentials("Amy@Example.COM", "pw");
    expect(mockedFindUniqueUser).toHaveBeenCalledWith({ where: { email: "amy@example.com" } });
  });

  it("throws AccountSuspended before even checking the password", async () => {
    mockedFindUniqueUser.mockResolvedValue(baseUser({ suspended: true }));
    await expect(verifyUserCredentials("a@b.com", "correct")).rejects.toThrow(AccountSuspended);
    expect(mockedCompare).not.toHaveBeenCalled();
  });

  it("throws AccountLocked while lockedUntil is still in the future, without touching the password", async () => {
    const future = new Date(Date.now() + 5 * 60 * 1000);
    mockedFindUniqueUser.mockResolvedValue(baseUser({ lockedUntil: future }));
    await expect(verifyUserCredentials("a@b.com", "correct")).rejects.toThrow(AccountLocked);
    expect(mockedCompare).not.toHaveBeenCalled();
  });

  it("does NOT throw AccountLocked once lockedUntil has passed", async () => {
    const past = new Date(Date.now() - 1000);
    mockedFindUniqueUser.mockResolvedValue(baseUser({ lockedUntil: past }));
    mockedCompare.mockResolvedValue(true);
    const result = await verifyUserCredentials("a@b.com", "correct");
    expect(result).not.toBeNull();
  });

  it("locks the account on the 5th consecutive wrong password, not before", async () => {
    mockedFindUniqueUser.mockResolvedValue(baseUser({ failedLoginCount: 3 }));
    mockedCompare.mockResolvedValue(false);
    await verifyUserCredentials("a@b.com", "wrong");
    // 4th failure — should increment the counter, not lock yet.
    expect(mockedUpdateUser).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { failedLoginCount: 4, lockedUntil: null },
    });
  });

  it("locks and resets the counter on the 5th consecutive wrong password", async () => {
    mockedFindUniqueUser.mockResolvedValue(baseUser({ failedLoginCount: 4 }));
    mockedCompare.mockResolvedValue(false);
    await verifyUserCredentials("a@b.com", "wrong");
    const call = mockedUpdateUser.mock.calls[0][0];
    expect(call.data.failedLoginCount).toBe(0);
    expect(call.data.lockedUntil).toBeInstanceOf(Date);
  });

  it("clears the failed-login counter on a successful login", async () => {
    mockedFindUniqueUser.mockResolvedValue(baseUser({ failedLoginCount: 2 }));
    mockedCompare.mockResolvedValue(true);
    await verifyUserCredentials("a@b.com", "correct");
    expect(mockedUpdateUser).toHaveBeenCalledWith({ where: { id: "u1" }, data: { failedLoginCount: 0 } });
  });

  it("throws PasswordResetRequired for correct credentials when an admin has forced a reset", async () => {
    mockedFindUniqueUser.mockResolvedValue(baseUser({ forcePasswordReset: true }));
    mockedCompare.mockResolvedValue(true);
    await expect(verifyUserCredentials("a@b.com", "correct")).rejects.toThrow(PasswordResetRequired);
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
    mockedFindUniqueAdmin.mockResolvedValue(baseAdmin());
    mockedCompare.mockResolvedValue(false);
    const result = await verifyAdminCredentials("boss@x.com", "wrong");
    expect(result).toBeNull();
  });

  it("returns the admin for correct credentials, with no email-verification concept at all", async () => {
    mockedFindUniqueAdmin.mockResolvedValue(baseAdmin());
    mockedCompare.mockResolvedValue(true);
    const result = await verifyAdminCredentials("boss@x.com", "correct");
    expect(result).toEqual({ id: "a1", email: "boss@x.com", name: "Boss", role: "MASTER" });
  });

  it("checks the AdminUser table, never the User table — these must stay fully separate", async () => {
    mockedFindUniqueAdmin.mockResolvedValue(baseAdmin({ role: "STAFF" }));
    mockedCompare.mockResolvedValue(true);
    await verifyAdminCredentials("boss@x.com", "correct");
    expect(mockedFindUniqueUser).not.toHaveBeenCalled();
  });

  it("throws AccountSuspended before even checking the password", async () => {
    mockedFindUniqueAdmin.mockResolvedValue(baseAdmin({ suspended: true }));
    await expect(verifyAdminCredentials("boss@x.com", "correct")).rejects.toThrow(AccountSuspended);
    expect(mockedCompare).not.toHaveBeenCalled();
  });

  it("throws AccountLocked while lockedUntil is still in the future, without touching the password", async () => {
    const future = new Date(Date.now() + 5 * 60 * 1000);
    mockedFindUniqueAdmin.mockResolvedValue(baseAdmin({ lockedUntil: future }));
    await expect(verifyAdminCredentials("boss@x.com", "correct")).rejects.toThrow(AccountLocked);
    expect(mockedCompare).not.toHaveBeenCalled();
  });

  it("does NOT throw AccountLocked once lockedUntil has passed", async () => {
    const past = new Date(Date.now() - 1000);
    mockedFindUniqueAdmin.mockResolvedValue(baseAdmin({ lockedUntil: past }));
    mockedCompare.mockResolvedValue(true);
    const result = await verifyAdminCredentials("boss@x.com", "correct");
    expect(result).not.toBeNull();
  });

  it("locks the admin account on the 5th consecutive wrong password, not before", async () => {
    mockedFindUniqueAdmin.mockResolvedValue(baseAdmin({ failedLoginCount: 3 }));
    mockedCompare.mockResolvedValue(false);
    await verifyAdminCredentials("boss@x.com", "wrong");
    expect(mockedUpdateAdmin).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: { failedLoginCount: 4, lockedUntil: null, lockoutCount: 0 },
    });
  });

  it("locks and resets the counter on the 5th consecutive wrong password", async () => {
    mockedFindUniqueAdmin.mockResolvedValue(baseAdmin({ failedLoginCount: 4, lockoutCount: 1 }));
    mockedCompare.mockResolvedValue(false);
    await verifyAdminCredentials("boss@x.com", "wrong");
    const call = mockedUpdateAdmin.mock.calls[0][0];
    expect(call.data.failedLoginCount).toBe(0);
    expect(call.data.lockedUntil).toBeInstanceOf(Date);
    expect(call.data.lockoutCount).toBe(2);
  });

  it("clears the failed-login counter on a successful admin login", async () => {
    mockedFindUniqueAdmin.mockResolvedValue(baseAdmin({ failedLoginCount: 2 }));
    mockedCompare.mockResolvedValue(true);
    await verifyAdminCredentials("boss@x.com", "correct");
    expect(mockedUpdateAdmin).toHaveBeenCalledWith({ where: { id: "a1" }, data: { failedLoginCount: 0 } });
  });
});
