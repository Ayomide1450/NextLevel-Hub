import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockGetVerifiedUserId, mockCheckRateLimit, mockFindUnique, mockSignedUrl, mockGetTeamContext } = vi.hoisted(() => ({
  mockGetVerifiedUserId: vi.fn(),
  mockCheckRateLimit: vi.fn(),
  mockFindUnique: vi.fn(),
  mockSignedUrl: vi.fn(),
  mockGetTeamContext: vi.fn(),
}));

vi.mock("@/lib/auth-helpers", () => ({ getVerifiedUserId: mockGetVerifiedUserId }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mockCheckRateLimit }));
vi.mock("@/lib/prisma", () => ({ prisma: { interviewSession: { findUnique: mockFindUnique } } }));
vi.mock("@/lib/supabase", () => ({ getInterviewAnswerVideoSignedUrl: mockSignedUrl }));
vi.mock("@/lib/recruiter-team", () => ({ getTeamContext: mockGetTeamContext }));

import { GET } from "@/app/api/recruiter/interview-sessions/[id]/video/route";

function makeContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

function screeningSession() {
  return {
    id: "session-1",
    status: "COMPLETED",
    requestedByRecruiterId: "owner-1",
    recordingPath: null,
    recordingDurationMs: null,
    application: {
      opportunity: { submittedBy: "owner-1", title: "Frontend Engineer", organization: "Acme" },
    },
    turns: [
      { turnIndex: 0, questionText: "Tell us about yourself", videoPath: "session-1/turn-0.webm", videoDurationMs: 42000 },
      { turnIndex: 1, questionText: "Describe a hard bug", videoPath: null, videoDurationMs: null },
    ],
  };
}

describe("GET /api/recruiter/interview-sessions/[id]/video", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVerifiedUserId.mockResolvedValue("owner-1");
    mockCheckRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["owner-1"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: true,
      canManageTeam: true,
    });
    mockFindUnique.mockResolvedValue(screeningSession());
    mockSignedUrl.mockImplementation(async (path: string) => `https://videos.example.com/${path}?sig=1`);
  });

  it("rejects an unauthenticated caller before touching the database", async () => {
    mockGetVerifiedUserId.mockResolvedValue(null);
    const res = await GET(new Request("https://example.com/api/recruiter/interview-sessions/session-1/video"), makeContext("session-1"));

    expect(res.status).toBe(401);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("rejects a rate-limited caller before touching the database", async () => {
    mockCheckRateLimit.mockResolvedValue({ allowed: false, retryAfterMs: 5000 });
    const res = await GET(new Request("https://example.com/api/recruiter/interview-sessions/session-1/video"), makeContext("session-1"));

    expect(res.status).toBe(429);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("does not surface video for a non-screening session", async () => {
    mockFindUnique.mockResolvedValue({ ...screeningSession(), application: null, requestedByRecruiterId: null });
    const res = await GET(new Request("https://example.com/api/recruiter/interview-sessions/session-1/video"), makeContext("session-1"));

    expect(res.status).toBe(404);
    expect(mockSignedUrl).not.toHaveBeenCalled();
  });

  it("does not surface video when the opportunity has no owner", async () => {
    mockFindUnique.mockResolvedValue({
      ...screeningSession(),
      application: { opportunity: { ...screeningSession().application.opportunity, submittedBy: null } },
    });
    const res = await GET(new Request("https://example.com/api/recruiter/interview-sessions/session-1/video"), makeContext("session-1"));

    expect(res.status).toBe(404);
    expect(mockSignedUrl).not.toHaveBeenCalled();
  });

  it("does not surface video to a recruiter outside the owner's team", async () => {
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["outsider-1"],
      ownerRecruiterId: "outsider-1",
      canInviteCandidates: true,
      canManageTeam: true,
    });
    const res = await GET(new Request("https://example.com/api/recruiter/interview-sessions/session-1/video"), makeContext("session-1"));

    expect(res.status).toBe(404);
    expect(mockSignedUrl).not.toHaveBeenCalled();
  });

  it("signs the session recording and each available answer clip for a team member", async () => {
    mockGetVerifiedUserId.mockResolvedValue("member-2");
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["member-2", "owner-1"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: true,
      canManageTeam: false,
    });
    mockFindUnique.mockResolvedValue({
      ...screeningSession(),
      requestedByRecruiterId: "owner-1",
      recordingPath: "session-1/recording.webm",
      recordingDurationMs: 180000,
    });

    const res = await GET(new Request("https://example.com/api/recruiter/interview-sessions/session-1/video"), makeContext("session-1"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mockSignedUrl).toHaveBeenCalledWith("session-1/recording.webm");
    expect(mockSignedUrl).toHaveBeenCalledWith("session-1/turn-0.webm");
    expect(mockSignedUrl).toHaveBeenCalledTimes(2);
    expect(body.recordingUrl).toBe("https://videos.example.com/session-1/recording.webm?sig=1");
    expect(body.turns[0].videoUrl).toBe("https://videos.example.com/session-1/turn-0.webm?sig=1");
    expect(body.turns[1].videoUrl).toBeNull();
  });
});
