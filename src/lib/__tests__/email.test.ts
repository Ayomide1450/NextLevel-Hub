import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Shared, stable mock fns referenced from inside the hoisted vi.mock
// factories below (vi.hoisted bridges the hoisting so the factory closures
// can see them) — this lets every test control exactly what SES/Resend
// "return" without a real network call or real AWS credentials.
const { mockSesSend, mockResendSend } = vi.hoisted(() => ({
  mockSesSend: vi.fn(),
  mockResendSend: vi.fn(),
}));

vi.mock("@aws-sdk/client-ses", () => ({
  SESClient: vi.fn().mockImplementation(() => ({ send: mockSesSend })),
  SendEmailCommand: vi.fn((input: unknown) => ({ input })),
  SendRawEmailCommand: vi.fn((input: unknown) => ({ input })),
}));

vi.mock("resend", () => ({
  Resend: vi.fn().mockImplementation(() => ({ emails: { send: mockResendSend } })),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    emailLog: { create: vi.fn(), update: vi.fn() },
  },
}));

const ORIGINAL_ENV = { ...process.env };

// email.ts decides which providers are configured once, at module-load
// time, off process.env — so every test that needs a different
// configuration has to reset the module registry and re-import fresh,
// after setting env vars for that scenario. This mirrors how the app itself
// actually behaves (env vars are fixed for a process's lifetime), just
// exercised per-test instead of per-deploy.
async function importEmailWith(env: Record<string, string | undefined>) {
  vi.resetModules();
  process.env = { ...ORIGINAL_ENV, ...env };
  return import("@/lib/email");
}

const SES_ENV = { AWS_ACCESS_KEY_ID: "AKIATEST", AWS_SECRET_ACCESS_KEY: "secret-test-value", AWS_REGION: "eu-west-1", RESEND_API_KEY: undefined };
const SES_AND_RESEND_ENV = { ...SES_ENV, RESEND_API_KEY: "resend-test-key" };
const RESEND_ONLY_ENV = { AWS_ACCESS_KEY_ID: undefined, AWS_SECRET_ACCESS_KEY: undefined, AWS_REGION: undefined, RESEND_API_KEY: "resend-test-key" };
const NEITHER_ENV = { AWS_ACCESS_KEY_ID: undefined, AWS_SECRET_ACCESS_KEY: undefined, AWS_REGION: undefined, RESEND_API_KEY: undefined };

beforeEach(() => {
  mockSesSend.mockReset();
  mockResendSend.mockReset();
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe("email.ts — provider selection", () => {
  it("sends via SES when configured, and never touches Resend", async () => {
    mockSesSend.mockResolvedValue({ MessageId: "ses-msg-1" });
    const { sendEmail, isEmailConfigured } = await importEmailWith(SES_AND_RESEND_ENV);
    const { prisma } = await import("@/lib/prisma");

    expect(isEmailConfigured()).toBe(true);
    await sendEmail("candidate@example.com", "Subject", "<p>hi</p>");

    expect(mockSesSend).toHaveBeenCalledTimes(1);
    expect(mockResendSend).not.toHaveBeenCalled();
    expect(prisma.emailLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ provider: "SES", status: "SENT" }) })
    );
  });

  it("falls back to Resend when SES fails", async () => {
    mockSesSend.mockRejectedValue(new Error("SES throttled"));
    mockResendSend.mockResolvedValue({ data: { id: "resend-msg-1" } });
    const { sendEmail } = await importEmailWith(SES_AND_RESEND_ENV);
    const { prisma } = await import("@/lib/prisma");

    await sendEmail("candidate@example.com", "Subject", "<p>hi</p>");

    expect(mockSesSend).toHaveBeenCalledTimes(1);
    expect(mockResendSend).toHaveBeenCalledTimes(1);
    expect(prisma.emailLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ provider: "RESEND", status: "SENT" }) })
    );
  });

  it("falls back to Resend when SES simply isn't configured", async () => {
    mockResendSend.mockResolvedValue({ data: { id: "resend-msg-2" } });
    const { sendEmail, isEmailConfigured } = await importEmailWith(RESEND_ONLY_ENV);

    expect(isEmailConfigured()).toBe(true);
    await sendEmail("candidate@example.com", "Subject", "<p>hi</p>");

    expect(mockSesSend).not.toHaveBeenCalled();
    expect(mockResendSend).toHaveBeenCalledTimes(1);
  });

  it("logs FAILED and never throws when neither provider is configured", async () => {
    const { sendEmail, isEmailConfigured } = await importEmailWith(NEITHER_ENV);
    const { prisma } = await import("@/lib/prisma");

    expect(isEmailConfigured()).toBe(false);
    await expect(sendEmail("candidate@example.com", "Subject", "<p>hi</p>")).resolves.toBeUndefined();

    expect(mockSesSend).not.toHaveBeenCalled();
    expect(mockResendSend).not.toHaveBeenCalled();
    expect(prisma.emailLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "FAILED", errorType: "NOT_CONFIGURED" }) })
    );
  });
});

describe("email.ts — idempotency", () => {
  it("skips a duplicate send when the idempotency key was already claimed", async () => {
    mockSesSend.mockResolvedValue({ MessageId: "ses-msg-3" });
    const { sendVerificationEmail } = await importEmailWith(SES_ENV);
    const { prisma } = await import("@/lib/prisma");

    const createMock = prisma.emailLog.create as unknown as ReturnType<typeof vi.fn>;
    // First call "wins" the claim; second call hits the unique constraint.
    createMock.mockResolvedValueOnce({ id: "log-1" }).mockRejectedValueOnce(new Error("Unique constraint failed on the fields: (`idempotencyKey`)"));

    await sendVerificationEmail("candidate@example.com", "https://app/verify-email/abc", "123456");
    await sendVerificationEmail("candidate@example.com", "https://app/verify-email/abc", "123456");

    // Only the first call reaches a provider — the second is caught by the
    // unique-constraint claim and returns before ever calling sendViaSES.
    expect(mockSesSend).toHaveBeenCalledTimes(1);
  });
});

describe("email.ts — security", () => {
  it("never lets a raw AWS credential leak into a thrown error or EmailLog entry", async () => {
    const secret = "super-secret-aws-value-should-never-appear";
    process.env = { ...ORIGINAL_ENV, AWS_ACCESS_KEY_ID: "AKIATEST", AWS_SECRET_ACCESS_KEY: secret, AWS_REGION: "eu-west-1", RESEND_API_KEY: undefined };
    vi.resetModules();
    mockSesSend.mockRejectedValue(new Error("SES send error (unrelated to credentials)"));
    const { sendEmail } = await import("@/lib/email");
    const { prisma } = await import("@/lib/prisma");

    await sendEmail("candidate@example.com", "Subject", "<p>hi</p>");

    const createMock = prisma.emailLog.create as unknown as ReturnType<typeof vi.fn>;
    const loggedPayload = JSON.stringify(createMock.mock.calls);
    expect(loggedPayload).not.toContain(secret);
  });
});
