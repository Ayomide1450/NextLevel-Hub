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
import { registerUser, PasswordTooWeak, EmailAlreadyExists } from "@/lib/register-user";

const mockedFindUnique = prisma.user.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedCreate = prisma.user.create as unknown as ReturnType<typeof vi.fn>;
const mockedTokenCreate = prisma.verificationToken.create as unknown as ReturnType<typeof vi.fn>;

describe("registerUser", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects a password under 8 characters BEFORE checking whether the email exists", async () => {
    await expect(registerUser({ name: "A", email: "a@b.com", password: "short" })).rejects.toThrow(PasswordTooWeak);
    // Checking password strength first, before hitting the DB, means a weak-password
    // guess never leaks whether that email already has an account.
    expect(mockedFindUnique).not.toHaveBeenCalled();
  });

  it("rejects a password that's long enough but missing required character types", async () => {
    // 14 lowercase letters — meets the length bar alone, but no uppercase, number, or symbol.
    await expect(registerUser({ name: "A", email: "a@b.com", password: "alllowercaseonly" })).rejects.toThrow(PasswordTooWeak);
  });

  it("accepts a password meeting every complexity requirement", async () => {
    mockedFindUnique.mockResolvedValue(null);
    mockedCreate.mockResolvedValue({ id: "u1", email: "a@b.com" });
    mockedTokenCreate.mockResolvedValue({});
    await expect(registerUser({ name: "A", email: "a@b.com", password: "Str0ng!Pass" })).resolves.toBeDefined();
  });

  it("rejects an email that already has an account", async () => {
    mockedFindUnique.mockResolvedValue({ id: "existing-user" });
    await expect(
      registerUser({ name: "A", email: "taken@example.com", password: "Str0ng!Pass" })
    ).rejects.toThrow(EmailAlreadyExists);
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("normalizes email case for both the duplicate check and the created account", async () => {
    mockedFindUnique.mockResolvedValue(null);
    mockedCreate.mockResolvedValue({ id: "u1", email: "amaka@x.com" });

    await registerUser({ name: "Amaka", email: "Amaka@X.com", password: "Str0ng!Pass" });

    expect(mockedFindUnique).toHaveBeenCalledWith({ where: { email: "amaka@x.com" } });
    expect(mockedCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ email: "amaka@x.com" }) })
    );
  });

  it("creates a verification token and sends the email on success", async () => {
    mockedFindUnique.mockResolvedValue(null);
    mockedCreate.mockResolvedValue({ id: "u1", email: "new@example.com" });

    const result = await registerUser({ name: "New", email: "new@example.com", password: "Str0ng!Pass" });

    expect(mockedTokenCreate).toHaveBeenCalledTimes(1);
    expect(sendVerificationEmail).toHaveBeenCalledWith(
      "new@example.com",
      expect.stringContaining("/verify-email/"),
      expect.stringMatching(/^\d{6}$/)
    );
    expect(result).toEqual({ id: "u1", email: "new@example.com" });
  });

  it("keeps a team invite callbackUrl in the verification link", async () => {
    mockedFindUnique.mockResolvedValue(null);
    mockedCreate.mockResolvedValue({ id: "u1", email: "new@example.com" });
    const callbackUrl = `/recruiter/team/accept/${"b".repeat(64)}`;

    await registerUser({
      name: "New",
      email: "new@example.com",
      password: "Str0ng!Pass",
      verificationCallbackUrl: callbackUrl,
    });

    expect(sendVerificationEmail).toHaveBeenCalledWith(
      "new@example.com",
      expect.stringContaining(`callbackUrl=${encodeURIComponent(callbackUrl)}`),
      expect.stringMatching(/^\d{6}$/)
    );
  });

  it("ignores a verification callbackUrl that is not a team invite accept path", async () => {
    mockedFindUnique.mockResolvedValue(null);
    mockedCreate.mockResolvedValue({ id: "u1", email: "new@example.com" });

    await registerUser({
      name: "New",
      email: "new@example.com",
      password: "Str0ng!Pass",
      verificationCallbackUrl: "/admin/users",
    });

    expect(sendVerificationEmail).toHaveBeenCalledWith(
      "new@example.com",
      expect.not.stringContaining("callbackUrl="),
      expect.stringMatching(/^\d{6}$/)
    );
  });

  it("does NOT sign the user in or return a password/hash in the result", async () => {
    mockedFindUnique.mockResolvedValue(null);
    mockedCreate.mockResolvedValue({ id: "u1", email: "new@example.com", passwordHash: "hashed-password" });

    const result = await registerUser({ name: "New", email: "new@example.com", password: "Str0ng!Pass" });

    expect(result).not.toHaveProperty("passwordHash");
    expect(result).not.toHaveProperty("password");
  });
});
