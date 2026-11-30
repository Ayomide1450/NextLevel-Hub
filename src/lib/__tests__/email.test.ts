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

// Reply-To is how a recruiter-triggered email reads as the hiring company's
// own without that company publishing DKIM/SPF for our sender — SES and
// Resend both refuse an unverified From identity outright, so a true custom
// From isn't an option. See Profile.companyReplyToEmail.
describe("email.ts — candidate stage update (company Reply-To)", () => {
  it("sends under the company name from our verified address, with replies routed to the company", async () => {
    mockSesSend.mockResolvedValue({ MessageId: "ses-stage-1" });
    const { sendCandidateStageUpdateEmail } = await importEmailWith({
      ...SES_ENV,
      EMAIL_FROM_NOREPLY: "NextLevel Hub <noreply@nextlevelhub.xyz>",
    });

    await sendCandidateStageUpdateEmail(
      "ada@example.com",
      "Ada Lovelace",
      "Verisca",
      "Backend Engineer",
      "REJECTED",
      "hello@verisca.org"
    );

    const input = mockSesSend.mock.calls[0][0].input;
    // Display name is the company; the address stays ours, because it's the
    // only one our provider is authorised to send from.
    expect(input.Source).toBe("Verisca <noreply@nextlevelhub.xyz>");
    expect(input.ReplyToAddresses).toEqual(["hello@verisca.org"]);
    expect(input.Destination.ToAddresses).toEqual(["ada@example.com"]);
  });

  it("passes Reply-To through the Resend fallback too", async () => {
    mockSesSend.mockRejectedValue(new Error("SES down"));
    mockResendSend.mockResolvedValue({ data: { id: "resend-stage-1" }, error: null });
    const { sendCandidateStageUpdateEmail } = await importEmailWith(SES_AND_RESEND_ENV);

    await sendCandidateStageUpdateEmail(
      "ada@example.com",
      "Ada",
      "Verisca",
      "Backend Engineer",
      "REJECTED",
      "hello@verisca.org"
    );

    expect(mockResendSend).toHaveBeenCalledWith(
      expect.objectContaining({ replyTo: "hello@verisca.org", from: "Verisca <noreply@nextlevelhub.xyz>" })
    );
  });

  it("never mentions a score, and says a rejection plainly without inventing a reason", async () => {
    mockSesSend.mockResolvedValue({ MessageId: "ses-stage-2" });
    const { sendCandidateStageUpdateEmail } = await importEmailWith(SES_ENV);

    await sendCandidateStageUpdateEmail(
      "ada@example.com",
      "Ada",
      "Verisca",
      "Backend Engineer",
      "REJECTED",
      "hello@verisca.org"
    );

    const html = mockSesSend.mock.calls[0][0].input.Message.Body.Html.Data as string;
    expect(html).toContain("decided not to take your application further");
    // Nobody at the company spoke to this candidate — the AI conducted the
    // interview and the company reviewed the recording. Claiming a
    // conversation that never happened is the exact false implication this
    // letter must avoid, and a candidate who only ever talked to a machine
    // notices immediately.
    expect(html).not.toMatch(/candidates we spoke (with|to)|speaking with us|we spoke with you/i);
    expect(html).toContain("reviewed your interview");
    // The assessment belongs to the company — an AI sub-score is not a thing
    // to hand someone as the reason they were rejected.
    expect(html).not.toMatch(/\bscore\b|\/100|sub-score|integrity/i);
  });

  it("includes the recruiter's own note when given, escaped", async () => {
    mockSesSend.mockResolvedValue({ MessageId: "ses-stage-3" });
    const { sendCandidateStageUpdateEmail } = await importEmailWith(SES_ENV);

    await sendCandidateStageUpdateEmail(
      "ada@example.com",
      "Ada",
      "Verisca",
      "Backend Engineer",
      "FINAL_INTERVIEW",
      "hello@verisca.org",
      'Great conversation — <script>alert(1)</script> talk soon'
    );

    const html = mockSesSend.mock.calls[0][0].input.Message.Body.Html.Data as string;
    expect(html).toContain("Great conversation");
    expect(html).not.toContain("<script>");
    expect(html).toContain("border-left:3px solid");
  });

  it("omits the note block entirely when the message is blank", async () => {
    mockSesSend.mockResolvedValue({ MessageId: "ses-stage-4" });
    const { sendCandidateStageUpdateEmail } = await importEmailWith(SES_ENV);

    await sendCandidateStageUpdateEmail("ada@example.com", "Ada", "Verisca", "Backend Engineer", "OFFER", "hello@verisca.org", "   ");

    const html = mockSesSend.mock.calls[0][0].input.Message.Body.Html.Data as string;
    expect(html).not.toContain("A note from");
  });

  it("can't be used to inject a header through the company name or reply address", async () => {
    mockSesSend.mockResolvedValue({ MessageId: "ses-stage-5" });
    const { sendCandidateStageUpdateEmail } = await importEmailWith(SES_ENV);

    await sendCandidateStageUpdateEmail(
      "ada@example.com",
      "Ada",
      "Verisca\r\nBcc: attacker@evil.com",
      "Backend Engineer",
      "REJECTED",
      "hello@verisca.org\r\nBcc: attacker@evil.com"
    );

    const input = mockSesSend.mock.calls[0][0].input;
    expect(input.Source).not.toContain("\n");
    expect(input.Source).not.toContain("\r");
    expect(String(input.ReplyToAddresses[0])).not.toMatch(/[\r\n]/);
  });
});
