import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn(), create: vi.fn() },
    verificationToken: { create: vi.fn() },
  },
}));
vi.mock("@/lib/email", () => ({
  sendVerificationEmail: vi.fn(),
}));
vi.mock("bcryptjs", () => ({
  default: { hash: vi.fn().mockResolvedValue("hashed-password") },
}));

import { prisma } from "@/lib/prisma";
import { sendVerificationEmail } from "@/lib/email";
import { registerUser, PasswordTooShort, EmailAlreadyExists } from "@/lib/register-user";

const mockedFindUnique = prisma.user.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedCreate = prisma.user.create as unknown as ReturnType<typeof vi.fn>;
const mockedTokenCreate = prisma.verificationToken.create as unknown as ReturnType<typeof vi.fn>;

describe("registerUser", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects a password under 8 characters BEFORE checking whether the email exists", async () => {
    await expect(registerUser({ name: "A", email: "a@b.com", password: "short" })).rejects.toThrow(PasswordTooShort);
    // Checking password length first, before hitting the DB, means a weak-password
    // guess never leaks whether that email already has an account.
    expect(mockedFindUnique).not.toHaveBeenCalled();
  });

  it("rejects an email that already has an account", async () => {
    mockedFindUnique.mockResolvedValue({ id: "existing-user" });
    await expect(
      registerUser({ name: "A", email: "taken@example.com", password: "longenough1" })
    ).rejects.toThrow(EmailAlreadyExists);
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("normalizes email case for both the duplicate check and the created account", async () => {
    mockedFindUnique.mockResolvedValue(null);
    mockedCreate.mockResolvedValue({ id: "u1", email: "amaka@x.com" });

    await registerUser({ name: "Amaka", email: "Amaka@X.com", password: "longenough1" });

    expect(mockedFindUnique).toHaveBeenCalledWith({ where: { email: "amaka@x.com" } });
    expect(mockedCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ email: "amaka@x.com" }) })
    );
  });

  it("creates a verification token and sends the email on success", async () => {
    mockedFindUnique.mockResolvedValue(null);
    mockedCreate.mockResolvedValue({ id: "u1", email: "new@example.com" });

    const result = await registerUser({ name: "New", email: "new@example.com", password: "longenough1" });

    expect(mockedTokenCreate).toHaveBeenCalledTimes(1);
    expect(sendVerificationEmail).toHaveBeenCalledWith("new@example.com", expect.stringContaining("/verify-email/"));
    expect(result).toEqual({ id: "u1", email: "new@example.com" });
  });

  it("does NOT sign the user in or return a password/hash in the result", async () => {
    mockedFindUnique.mockResolvedValue(null);
    mockedCreate.mockResolvedValue({ id: "u1", email: "new@example.com", passwordHash: "hashed-password" });

    const result = await registerUser({ name: "New", email: "new@example.com", password: "longenough1" });

    expect(result).not.toHaveProperty("passwordHash");
    expect(result).not.toHaveProperty("password");
  });
});
