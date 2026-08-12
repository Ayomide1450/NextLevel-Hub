import { describe, it, expect, vi, beforeEach } from "vitest";

// No existing test in this repo imports an API route handler directly (see
// CLAUDE.md's testing conventions — everything else here is lib-level), but
// App Router route handlers are just plain async functions over the Fetch
// API's Request/Response, so this works the same way under plain-Node
// Vitest as every other test file: mock the boundaries, call the exported
// handler directly.
const { mockGetVerifiedAdmin, mockCheckRateLimit, mockSendContactFormConfirmation } = vi.hoisted(() => ({
  mockGetVerifiedAdmin: vi.fn(),
  mockCheckRateLimit: vi.fn(),
  mockSendContactFormConfirmation: vi.fn(),
}));

vi.mock("@/lib/admin-session", () => ({ getVerifiedAdmin: mockGetVerifiedAdmin }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mockCheckRateLimit }));
vi.mock("@/lib/email", () => ({
  sendContactFormConfirmation: mockSendContactFormConfirmation,
  sendCareerApplicationConfirmation: vi.fn(),
  sendCompanyVerificationEmail: vi.fn(),
  sendOpportunityApprovedEmail: vi.fn(),
  sendOpportunityRejectedEmail: vi.fn(),
  sendSubscriptionConfirmationEmail: vi.fn(),
  sendAdminRoleChangedEmail: vi.fn(),
}));

import { POST } from "@/app/api/email/send/route";

function makeRequest(body: unknown) {
  return new Request("https://example.com/api/email/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/email/send", () => {
  beforeEach(() => {
    mockGetVerifiedAdmin.mockReset();
    mockCheckRateLimit.mockReset();
    mockSendContactFormConfirmation.mockReset();
    mockCheckRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  });

  it("rejects an unauthenticated request without ever calling a send function", async () => {
    mockGetVerifiedAdmin.mockResolvedValue(null);
    const res = await POST(makeRequest({ emailType: "CONTACT_FORM_CONFIRMATION", to: "a@example.com", payload: {} }));

    expect(res.status).toBe(401);
    expect(mockSendContactFormConfirmation).not.toHaveBeenCalled();
  });

  it("rejects an unknown emailType without calling any provider", async () => {
    mockGetVerifiedAdmin.mockResolvedValue({ id: "admin-1", role: "STAFF" });
    const res = await POST(makeRequest({ emailType: "NOT_A_REAL_TYPE", to: "a@example.com", payload: {} }));

    expect(res.status).toBe(400);
    expect(mockSendContactFormConfirmation).not.toHaveBeenCalled();
  });

  it("rejects an invalid recipient address", async () => {
    mockGetVerifiedAdmin.mockResolvedValue({ id: "admin-1", role: "STAFF" });
    const res = await POST(makeRequest({ emailType: "CONTACT_FORM_CONFIRMATION", to: "not-an-email", payload: {} }));

    expect(res.status).toBe(400);
    expect(mockSendContactFormConfirmation).not.toHaveBeenCalled();
  });

  it("rejects a rate-limited caller", async () => {
    mockGetVerifiedAdmin.mockResolvedValue({ id: "admin-1", role: "STAFF" });
    mockCheckRateLimit.mockResolvedValue({ allowed: false, retryAfterMs: 5000 });
    const res = await POST(makeRequest({ emailType: "CONTACT_FORM_CONFIRMATION", to: "a@example.com", payload: {} }));

    expect(res.status).toBe(429);
    expect(mockSendContactFormConfirmation).not.toHaveBeenCalled();
  });

  it("dispatches a valid admin request to the right underlying function and returns success", async () => {
    mockGetVerifiedAdmin.mockResolvedValue({ id: "admin-1", role: "STAFF" });
    mockSendContactFormConfirmation.mockResolvedValue({ success: true });
    const res = await POST(makeRequest({ emailType: "CONTACT_FORM_CONFIRMATION", to: "a@example.com", payload: { name: "Ada" } }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ success: true });
    expect(mockSendContactFormConfirmation).toHaveBeenCalledWith("a@example.com", "Ada");
  });

  it("surfaces a real delivery failure as a non-200 without leaking provider error detail", async () => {
    mockGetVerifiedAdmin.mockResolvedValue({ id: "admin-1", role: "STAFF" });
    mockSendContactFormConfirmation.mockResolvedValue({ success: false });
    const res = await POST(makeRequest({ emailType: "CONTACT_FORM_CONFIRMATION", to: "a@example.com", payload: {} }));
    const body = await res.json();

    expect(res.status).toBe(502);
    expect(body.success).toBe(false);
    expect(JSON.stringify(body)).not.toMatch(/AWS|SES|Resend/i);
  });
});
