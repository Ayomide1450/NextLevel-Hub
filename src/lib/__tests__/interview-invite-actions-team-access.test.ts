import { describe, it, expect, beforeEach, vi } from "vitest";

const {
  mockFindUnique,
  mockUpdate,
  mockGetVerifiedUserId,
  mockGetTeamContext,
  mockCheckRateLimit,
  mockSendEmail,
  mockGenerateInviteCode,
  mockHashInviteCode,
  mockInviteExpiryFromNow,
} = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
  mockUpdate: vi.fn(),
  mockGetVerifiedUserId: vi.fn(),
  mockGetTeamContext: vi.fn(),
  mockCheckRateLimit: vi.fn(),
  mockSendEmail: vi.fn(),
  mockGenerateInviteCode: vi.fn(),
  mockHashInviteCode: vi.fn(),
  mockInviteExpiryFromNow: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { interviewInvite: { findUnique: mockFindUnique, update: mockUpdate } },
}));
vi.mock("@/lib/auth-helpers", () => ({ getVerifiedUserId: mockGetVerifiedUserId }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mockCheckRateLimit }));
vi.mock("@/lib/supabase", () => ({ getInterviewAnswerVideoSignedUrl: vi.fn() }));
vi.mock("@/lib/interview-integrity", () => ({ summarizeIntegrity: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendCompanyInterviewInviteEmail: mockSendEmail }));
vi.mock("@/lib/error-log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/recruiter-team", () => ({ getTeamContext: mockGetTeamContext }));
vi.mock("@/lib/interview-invite", () => ({
  generateInviteToken: vi.fn(),
  generateInviteCode: mockGenerateInviteCode,
  hashInviteCode: mockHashInviteCode,
  inviteExpiryFromNow: mockInviteExpiryFromNow,
  isInviteUsable: vi.fn(),
  normalizeEmail: (value: string) => value.toLowerCase(),
}));

import { POST } from "@/app/api/recruiter/interview-invites/[id]/route";

function makeContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

function actionRequest(action: "resend" | "revoke") {
  return new Request("https://example.com/api/recruiter/interview-invites/invite-1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  });
}

function invite() {
  return {
    id: "invite-1",
    recruiterId: "owner-1",
    status: "PENDING",
    token: "token-1",
    candidateEmail: "ada@example.com",
    candidateName: "Ada",
    companyName: "Acme",
    roleTitle: "Engineer",
  };
}

describe("POST /api/recruiter/interview-invites/[id] team access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVerifiedUserId.mockResolvedValue("member-2");
    mockFindUnique.mockResolvedValue(invite());
    mockCheckRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
    mockSendEmail.mockResolvedValue({ success: true });
    mockGenerateInviteCode.mockReturnValue("123456");
    mockHashInviteCode.mockReturnValue("hashed-code");
    mockInviteExpiryFromNow.mockReturnValue(new Date("2026-12-01T00:00:00.000Z"));
  });

  it("blocks a view-only teammate from resending or revoking", async () => {
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["member-2", "owner-1"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: false,
      canManageTeam: false,
    });

    const res = await POST(actionRequest("resend"), makeContext("invite-1"));

    expect(res.status).toBe(403);
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("lets a full-access teammate resend", async () => {
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["member-2", "owner-1"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: true,
      canManageTeam: false,
    });

    const res = await POST(actionRequest("resend"), makeContext("invite-1"));

    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(String(mockSendEmail.mock.calls[0][4])).toContain("?c=123456");
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "invite-1" },
      data: {
        codeHash: "hashed-code",
        expiresAt: new Date("2026-12-01T00:00:00.000Z"),
        failedAttempts: 0,
        emailSentAt: expect.any(Date),
      },
    });
  });

  it("resends an expired invite that was never completed or revoked", async () => {
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["owner-1", "member-2"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: true,
      canManageTeam: false,
    });
    mockFindUnique.mockResolvedValue({
      ...invite(),
      status: "STARTED",
      expiresAt: new Date("2020-01-01T00:00:00.000Z"),
    });

    const res = await POST(actionRequest("resend"), makeContext("invite-1"));

    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it("does not rotate the code when the email provider reports failure", async () => {
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["owner-1", "member-2"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: true,
      canManageTeam: false,
    });
    mockSendEmail.mockResolvedValue({ success: false });

    const res = await POST(actionRequest("resend"), makeContext("invite-1"));

    expect(res.status).toBe(502);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
