import { describe, it, expect, beforeEach, vi } from "vitest";

const {
  mockFindUnique,
  mockSessionFindUnique,
  mockUpdate,
  mockGetVerifiedUserId,
  mockGetTeamContext,
  mockCheckRateLimit,
  mockSendEmail,
  mockGenerateInviteCode,
  mockHashInviteCode,
  mockInviteExpiryFromNow,
  mockDeleteInterviewSession,
} = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
  mockSessionFindUnique: vi.fn(),
  mockUpdate: vi.fn(),
  mockGetVerifiedUserId: vi.fn(),
  mockGetTeamContext: vi.fn(),
  mockCheckRateLimit: vi.fn(),
  mockSendEmail: vi.fn(),
  mockGenerateInviteCode: vi.fn(),
  mockHashInviteCode: vi.fn(),
  mockInviteExpiryFromNow: vi.fn(),
  mockDeleteInterviewSession: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    interviewInvite: { findUnique: mockFindUnique, update: mockUpdate },
    interviewSession: { findUnique: mockSessionFindUnique },
  },
}));
vi.mock("@/lib/interview-deletion", () => ({ deleteInterviewSession: mockDeleteInterviewSession }));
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

function actionRequest(action: "resend" | "revoke" | "delete") {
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
    sessionId: null,
    status: "PENDING",
    token: "token-1",
    codeHash: "old-hash",
    expiresAt: new Date("2026-11-30T00:00:00.000Z"),
    failedAttempts: 2,
    emailSentAt: new Date("2026-11-29T00:00:00.000Z"),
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
    mockSessionFindUnique.mockResolvedValue({ status: "COMPLETED" });
    mockDeleteInterviewSession.mockResolvedValue(true);
  });

  it("blocks a view-only teammate from resending, revoking, or deleting", async () => {
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["member-2", "owner-1"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: false,
      canManageTeam: false,
    });
    mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", status: "COMPLETED" });

    const resend = await POST(actionRequest("resend"), makeContext("invite-1"));
    const revoke = await POST(actionRequest("revoke"), makeContext("invite-1"));
    const remove = await POST(actionRequest("delete"), makeContext("invite-1"));

    expect(resend.status).toBe(403);
    expect(revoke.status).toBe(403);
    expect(remove.status).toBe(403);
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDeleteInterviewSession).not.toHaveBeenCalled();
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

  it("restores the old code when the email provider reports failure", async () => {
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["owner-1", "member-2"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: true,
      canManageTeam: false,
    });
    mockSendEmail.mockResolvedValue({ success: false });

    const res = await POST(actionRequest("resend"), makeContext("invite-1"));

    expect(res.status).toBe(502);
    expect(mockUpdate).toHaveBeenCalledTimes(2);
    expect(mockUpdate.mock.calls[1][0].data).toEqual({
      codeHash: "old-hash",
      expiresAt: new Date("2026-11-30T00:00:00.000Z"),
      failedAttempts: 2,
      emailSentAt: new Date("2026-11-29T00:00:00.000Z"),
    });
  });

  it("lets a full-access teammate delete a submitted interview", async () => {
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["owner-1", "member-2"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: true,
      canManageTeam: false,
    });
    mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", status: "COMPLETED" });

    const res = await POST(actionRequest("delete"), makeContext("invite-1"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true });
    expect(mockSessionFindUnique).toHaveBeenCalledWith({ where: { id: "sess-1" }, select: { status: true } });
    expect(mockDeleteInterviewSession).toHaveBeenCalledWith("sess-1");
  });

  it("refuses to delete an interview that was not submitted", async () => {
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["owner-1", "member-2"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: true,
      canManageTeam: false,
    });
    mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", status: "STARTED" });
    mockSessionFindUnique.mockResolvedValue({ status: "IN_PROGRESS" });

    const res = await POST(actionRequest("delete"), makeContext("invite-1"));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("Only a submitted interview can be deleted");
    expect(mockDeleteInterviewSession).not.toHaveBeenCalled();
  });
});
