import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockGetVerifiedUserId, mockResolveVerifiedCompany, mockGetTeamContext, mockIsSpeechToTextConfigured, mockCheckRateLimit } =
  vi.hoisted(() => ({
    mockGetVerifiedUserId: vi.fn(),
    mockResolveVerifiedCompany: vi.fn(),
    mockGetTeamContext: vi.fn(),
    mockIsSpeechToTextConfigured: vi.fn(),
    mockCheckRateLimit: vi.fn(),
  }));

vi.mock("@/lib/auth-helpers", () => ({ getVerifiedUserId: mockGetVerifiedUserId }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mockCheckRateLimit }));
vi.mock("@/lib/speech-to-text", () => ({ isSpeechToTextConfigured: mockIsSpeechToTextConfigured }));
vi.mock("@/lib/tts-voices", () => ({ isValidVoice: () => true, DEFAULT_VOICE: "orpheus" }));
vi.mock("@/lib/email", () => ({ sendCompanyInterviewInviteEmail: vi.fn() }));
vi.mock("@/lib/error-log", () => ({ logError: vi.fn() }));
vi.mock("@/lib/recruiter-team", () => ({
  getTeamContext: mockGetTeamContext,
  resolveVerifiedCompany: mockResolveVerifiedCompany,
}));
vi.mock("@/lib/interview-invite", () => ({
  generateInviteToken: vi.fn(),
  generateInviteCode: vi.fn(),
  hashInviteCode: vi.fn(),
  inviteExpiryFromNow: vi.fn(),
  isInviteUsable: vi.fn(),
  normalizeEmail: (value: string) => value.toLowerCase(),
}));

import { POST } from "@/app/api/recruiter/interview-invites/route";

function request() {
  return new Request("https://example.com/api/recruiter/interview-invites", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ candidates: [{ name: "Ada", email: "ada@example.com" }] }),
  });
}

describe("POST /api/recruiter/interview-invites team access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVerifiedUserId.mockResolvedValue("member-2");
    mockResolveVerifiedCompany.mockResolvedValue({ ok: true, companyName: "Acme", ownerRecruiterId: "owner-1" });
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["member-2", "owner-1"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: false,
      canManageTeam: false,
    });
    mockIsSpeechToTextConfigured.mockReturnValue(false);
    mockCheckRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  });

  it("blocks a view-only teammate from inviting candidates", async () => {
    const res = await POST(request());

    expect(res.status).toBe(403);
    expect(mockCheckRateLimit).not.toHaveBeenCalled();
  });

  it("does not block a full-access teammate on permissions", async () => {
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["member-2", "owner-1"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: true,
      canManageTeam: false,
    });

    const res = await POST(request());

    expect(res.status).toBe(501);
  });
});
