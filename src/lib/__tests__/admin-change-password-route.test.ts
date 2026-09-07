import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockGetVerifiedAdmin, mockCheckRateLimit, mockFindUnique, mockUpdate, mockSendEmail, mockCompare, mockHash } = vi.hoisted(() => ({
  mockGetVerifiedAdmin: vi.fn(),
  mockCheckRateLimit: vi.fn(),
  mockFindUnique: vi.fn(),
  mockUpdate: vi.fn(),
  mockSendEmail: vi.fn(),
  mockCompare: vi.fn(),
  mockHash: vi.fn(),
}));

vi.mock("@/lib/admin-session", () => ({ getVerifiedAdmin: mockGetVerifiedAdmin }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mockCheckRateLimit }));
vi.mock("@/lib/prisma", () => ({ prisma: { adminUser: { findUnique: mockFindUnique, update: mockUpdate } } }));
vi.mock("@/lib/admin-audit", () => ({ logAdminAction: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: mockSendEmail }));
vi.mock("bcryptjs", () => ({ default: { compare: mockCompare, hash: mockHash } }));

import { POST } from "@/app/api/admin/profile/change-password/route";

function makeRequest(body: unknown) {
  return new Request("https://example.com/api/admin/profile/change-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/admin/profile/change-password", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
    mockSendEmail.mockResolvedValue(undefined);
  });

  it("rejects an unauthenticated request", async () => {
    mockGetVerifiedAdmin.mockResolvedValue(null);
    const res = await POST(makeRequest({ currentPassword: "old", newPassword: "New1234!" }));
    expect(res.status).toBe(401);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("rejects a rate-limited caller", async () => {
    mockGetVerifiedAdmin.mockResolvedValue({ id: "admin-1", name: "Ada" });
    mockCheckRateLimit.mockResolvedValue({ allowed: false, retryAfterMs: 5000 });
    const res = await POST(makeRequest({ currentPassword: "old", newPassword: "New1234!" }));
    expect(res.status).toBe(429);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("rejects a missing field without hitting the database", async () => {
    mockGetVerifiedAdmin.mockResolvedValue({ id: "admin-1", name: "Ada" });
    const res = await POST(makeRequest({ currentPassword: "old" }));
    expect(res.status).toBe(400);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("rejects a weak new password", async () => {
    mockGetVerifiedAdmin.mockResolvedValue({ id: "admin-1", name: "Ada" });
    const res = await POST(makeRequest({ currentPassword: "old", newPassword: "weak" }));
    expect(res.status).toBe(400);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("rejects when the current password is wrong", async () => {
    mockGetVerifiedAdmin.mockResolvedValue({ id: "admin-1", name: "Ada" });
    mockFindUnique.mockResolvedValue({ passwordHash: "hashed-old", email: "ada@example.com", name: "Ada" });
    mockCompare.mockResolvedValueOnce(false); // current password check fails
    const res = await POST(makeRequest({ currentPassword: "wrong", newPassword: "New1234!" }));
    const body = await res.json();
    expect(res.status).toBe(400);
    expect(body.error).toMatch(/incorrect/i);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("rejects reusing the exact same password", async () => {
    mockGetVerifiedAdmin.mockResolvedValue({ id: "admin-1", name: "Ada" });
    mockFindUnique.mockResolvedValue({ passwordHash: "hashed-old", email: "ada@example.com", name: "Ada" });
    mockCompare.mockResolvedValueOnce(true).mockResolvedValueOnce(true); // current matches, and new === current
    const res = await POST(makeRequest({ currentPassword: "Old1234!", newPassword: "Old1234!" }));
    const body = await res.json();
    expect(res.status).toBe(400);
    expect(body.error).toMatch(/current password/i);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("updates the password, logs the action, and best-effort emails a notification on success", async () => {
    mockGetVerifiedAdmin.mockResolvedValue({ id: "admin-1", name: "Ada" });
    mockFindUnique.mockResolvedValue({ passwordHash: "hashed-old", email: "ada@example.com", name: "Ada" });
    mockCompare.mockResolvedValueOnce(true).mockResolvedValueOnce(false); // current matches, new differs
    mockHash.mockResolvedValue("hashed-new");
    mockUpdate.mockResolvedValue({});

    const res = await POST(makeRequest({ currentPassword: "Old1234!", newPassword: "New1234!" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.message).toMatch(/updated/i);
    expect(mockUpdate).toHaveBeenCalledWith({ where: { id: "admin-1" }, data: { passwordHash: "hashed-new" } });
    expect(mockSendEmail).toHaveBeenCalledWith("ada@example.com", expect.stringMatching(/password was changed/i), expect.any(String));
  });

  it("still succeeds even if the notification email fails to send", async () => {
    mockGetVerifiedAdmin.mockResolvedValue({ id: "admin-1", name: "Ada" });
    mockFindUnique.mockResolvedValue({ passwordHash: "hashed-old", email: "ada@example.com", name: "Ada" });
    mockCompare.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    mockHash.mockResolvedValue("hashed-new");
    mockUpdate.mockResolvedValue({});
    mockSendEmail.mockRejectedValue(new Error("provider down"));

    const res = await POST(makeRequest({ currentPassword: "Old1234!", newPassword: "New1234!" }));
    expect(res.status).toBe(200);
  });
});
