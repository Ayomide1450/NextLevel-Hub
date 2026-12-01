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
  mockArchiveInterviewSession,
  mockRestoreInterviewSession,
  mockUserFindUnique,
  mockSendStageEmail,
  mockEventCreate,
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
  mockArchiveInterviewSession: vi.fn(),
  mockRestoreInterviewSession: vi.fn(),
  mockUserFindUnique: vi.fn(),
  mockSendStageEmail: vi.fn(),
  mockEventCreate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    interviewInvite: { findUnique: mockFindUnique, update: mockUpdate },
    interviewSession: { findUnique: mockSessionFindUnique },
    user: { findUnique: mockUserFindUnique },
    interviewInviteEvent: { create: mockEventCreate },
  },
}));
vi.mock("@/lib/interview-deletion", () => ({
  deleteInterviewSession: mockDeleteInterviewSession,
  archiveInterviewSession: mockArchiveInterviewSession,
  restoreInterviewSession: mockRestoreInterviewSession,
}));
vi.mock("@/lib/auth-helpers", () => ({ getVerifiedUserId: mockGetVerifiedUserId }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mockCheckRateLimit }));
vi.mock("@/lib/supabase", () => ({ getInterviewAnswerVideoSignedUrl: vi.fn() }));
vi.mock("@/lib/interview-integrity", () => ({ summarizeIntegrity: vi.fn() }));
vi.mock("@/lib/email", () => ({
  sendCompanyInterviewInviteEmail: mockSendEmail,
  sendCandidateStageUpdateEmail: mockSendStageEmail,
}));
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

function actionRequest(
  action: "resend" | "revoke" | "delete" | "restore" | "delete-permanently" | "set-stage",
  extra: Record<string, unknown> = {}
) {
  return new Request("https://example.com/api/recruiter/interview-invites/invite-1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...extra }),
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
    mockArchiveInterviewSession.mockResolvedValue(true);
    mockRestoreInterviewSession.mockResolvedValue(true);
    mockSendStageEmail.mockResolvedValue({ success: true });
    mockEventCreate.mockResolvedValue({});
    mockUserFindUnique.mockResolvedValue({
      email: "recruiter@verisca.org",
      profile: { companyReplyToEmail: "hello@verisca.org" },
    });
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
        // Cleared so the fresh 48-hour window gets its own expiry nudge —
        // a resend is a new invitation, not a repeat of the old one.
        reminderSentAt: null,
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
    // Archived, NOT purged — "Delete" has to be undoable from the Deleted
    // view, so the destructive path is a separate, explicit action.
    expect(mockArchiveInterviewSession).toHaveBeenCalledWith("sess-1", "member-2");
    expect(mockDeleteInterviewSession).not.toHaveBeenCalled();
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
  // set-stage now checks whether the AI interview was actually sat, so the
  // session lookup has to resolve for these.
  const fullAccessTeam = {
    visibleRecruiterIds: ["owner-1", "member-2"],
    ownerRecruiterId: "owner-1",
    canInviteCandidates: true,
    canManageTeam: false,
  };

  it("moves a candidate to a later stage, recording who did it", async () => {
    mockGetTeamContext.mockResolvedValue(fullAccessTeam);
    mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", status: "COMPLETED" });
    mockUpdate.mockResolvedValue({ stage: "OFFER", stageUpdatedAt: new Date("2026-11-30T12:00:00.000Z") });

    const res = await POST(actionRequest("set-stage", { stage: "OFFER" }), makeContext("invite-1"));

    expect(res.status).toBe(200);
    const data = mockUpdate.mock.calls[0][0].data;
    expect(data.stage).toBe("OFFER");
    expect(data.stageUpdatedBy).toBe("member-2");
    expect(data.stageUpdatedAt).toBeInstanceOf(Date);
  });

  it("rejects a candidate through the same stage action", async () => {
    mockGetTeamContext.mockResolvedValue(fullAccessTeam);
    mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", status: "COMPLETED" });
    mockUpdate.mockResolvedValue({ stage: "REJECTED", stageUpdatedAt: new Date() });

    const res = await POST(actionRequest("set-stage", { stage: "REJECTED" }), makeContext("invite-1"));

    expect(res.status).toBe(200);
    expect(mockUpdate.mock.calls[0][0].data.stage).toBe("REJECTED");
  });

  // The route validates against interview-stage.ts's vocabulary, not the
  // ApplicationStatus enum — an application-only stage must not slip through.
  it("refuses a stage outside the interview vocabulary", async () => {
    mockGetTeamContext.mockResolvedValue(fullAccessTeam);
    mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", status: "COMPLETED" });

    for (const stage of ["UNDER_REVIEW", "INTERESTED", "NOT_A_STAGE", "", 7, null]) {
      const res = await POST(actionRequest("set-stage", { stage }), makeContext("invite-1"));
      expect(res.status).toBe(400);
    }
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("refuses a stage change on a deleted interview", async () => {
    mockGetTeamContext.mockResolvedValue(fullAccessTeam);
    mockFindUnique.mockResolvedValue({
      ...invite(),
      sessionId: "sess-1",
      status: "COMPLETED",
      deletedAt: new Date(),
    });

    const res = await POST(actionRequest("set-stage", { stage: "OFFER" }), makeContext("invite-1"));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("Restore this interview");
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("restores a deleted interview", async () => {
    mockGetTeamContext.mockResolvedValue(fullAccessTeam);
    mockFindUnique.mockResolvedValue({
      ...invite(),
      sessionId: "sess-1",
      status: "REVOKED",
      deletedAt: new Date(),
    });

    const res = await POST(actionRequest("restore"), makeContext("invite-1"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ restored: true });
    expect(mockRestoreInterviewSession).toHaveBeenCalledWith("sess-1");
  });

  it("explains why a purged interview can't be restored", async () => {
    mockGetTeamContext.mockResolvedValue(fullAccessTeam);
    mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", deletedAt: new Date() });
    mockRestoreInterviewSession.mockResolvedValue(false);

    const res = await POST(actionRequest("restore"), makeContext("invite-1"));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("permanently deleted");
  });

  // The destructive path is gated on the interview already being in the
  // Deleted view, so it can never be one misclick from the active list.
  it("refuses a permanent delete on an interview that wasn't deleted first", async () => {
    mockGetTeamContext.mockResolvedValue(fullAccessTeam);
    mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", status: "COMPLETED", deletedAt: null });

    const res = await POST(actionRequest("delete-permanently"), makeContext("invite-1"));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("Delete this interview first");
    expect(mockDeleteInterviewSession).not.toHaveBeenCalled();
  });

  it("purges an interview that is already in the Deleted view", async () => {
    mockGetTeamContext.mockResolvedValue(fullAccessTeam);
    mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", deletedAt: new Date() });

    const res = await POST(actionRequest("delete-permanently"), makeContext("invite-1"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ purged: true });
    expect(mockDeleteInterviewSession).toHaveBeenCalledWith("sess-1");
  });

  it("purges an interview archived before invites carried deletedAt", async () => {
    // Legacy rows: the session is already DELETED but the invite's deletedAt
    // was never set, so they still show in the Deleted view. Refusing them
    // here is what made "Delete permanently" look broken.
    mockGetTeamContext.mockResolvedValue(fullAccessTeam);
    mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", status: "COMPLETED", deletedAt: null });
    mockSessionFindUnique.mockResolvedValue({ status: "DELETED" });

    const res = await POST(actionRequest("delete-permanently"), makeContext("invite-1"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ purged: true });
    expect(mockDeleteInterviewSession).toHaveBeenCalledWith("sess-1");
  });

  it("blocks a view-only teammate from every new action too", async () => {
    mockGetTeamContext.mockResolvedValue({ ...fullAccessTeam, canInviteCandidates: false });
    mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", status: "COMPLETED" });

    for (const req of [
      actionRequest("set-stage", { stage: "REJECTED" }),
      actionRequest("restore"),
      actionRequest("delete-permanently"),
    ]) {
      const res = await POST(req, makeContext("invite-1"));
      expect(res.status).toBe(403);
    }
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockRestoreInterviewSession).not.toHaveBeenCalled();
    expect(mockDeleteInterviewSession).not.toHaveBeenCalled();
  });
  // The candidate email is strictly opt-in: the stage change is internal
  // bookkeeping, and an unexpected automated rejection lands badly.
  describe("candidate notification", () => {
    beforeEach(() => {
      mockGetTeamContext.mockResolvedValue(fullAccessTeam);
      mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", status: "COMPLETED" });
      mockUpdate.mockResolvedValue({ stage: "REJECTED", stageUpdatedAt: new Date() });
    });

    it("sends nothing unless the recruiter asked for it", async () => {
      const res = await POST(actionRequest("set-stage", { stage: "REJECTED" }), makeContext("invite-1"));

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ notified: false });
      expect(mockSendStageEmail).not.toHaveBeenCalled();
    });

    it("emails the candidate under the company name with the company reply address", async () => {
      const res = await POST(
        actionRequest("set-stage", { stage: "REJECTED", notifyCandidate: true, candidateMessage: "All the best." }),
        makeContext("invite-1")
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ notified: true });
      expect(mockSendStageEmail).toHaveBeenCalledWith(
        "ada@example.com",
        "Ada",
        "Acme",
        "Engineer",
        "REJECTED",
        "hello@verisca.org",
        "All the best.",
        null // company logo — unset on this fixture
      );
    });

    // Reply-To comes from the invite's OWNER, not the teammate clicking —
    // the email speaks for the company, so a member mustn't redirect
    // candidate replies to themselves.
    it("resolves the reply address from the invite's owning recruiter", async () => {
      await POST(
        actionRequest("set-stage", { stage: "REJECTED", notifyCandidate: true }),
        makeContext("invite-1")
      );

      // resolveActorName also reads User, so assert the SENDER lookup
      // specifically: it must target the invite's owner, not the clicker.
      expect(mockUserFindUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "owner-1" },
          select: expect.objectContaining({ email: true }),
        })
      );
    });

    it("falls back to the owner's account email when no company inbox is set", async () => {
      mockUserFindUnique.mockResolvedValue({ email: "recruiter@verisca.org", profile: { companyReplyToEmail: null } });

      await POST(actionRequest("set-stage", { stage: "REJECTED", notifyCandidate: true }), makeContext("invite-1"));

      expect(mockSendStageEmail.mock.calls[0][5]).toBe("recruiter@verisca.org");
    });

    // Every progress stage can now be emailed about, not just the four
    // decision points: a candidate waiting to hear anything doesn't
    // experience "you've been shortlisted" as noise, and the recruiter is
    // opting in per move anyway.
    it("emails on the progress stages too, not just the decision points", async () => {
      for (const stage of ["SHORTLISTED", "ASSESSMENT", "REFERENCE_CHECK"]) {
        vi.clearAllMocks();
        mockGetTeamContext.mockResolvedValue(fullAccessTeam);
        mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", status: "COMPLETED" });
        mockSessionFindUnique.mockResolvedValue({ status: "COMPLETED" });
        mockUserFindUnique.mockResolvedValue({
          email: "recruiter@verisca.org",
          profile: { companyReplyToEmail: "hello@verisca.org" },
        });
        mockSendStageEmail.mockResolvedValue({ success: true });
        mockUpdate.mockResolvedValue({ stage, stageUpdatedAt: new Date() });

        const res = await POST(
          actionRequest("set-stage", { stage, notifyCandidate: true }),
          makeContext("invite-1")
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ notified: true });
        expect(mockSendStageEmail.mock.calls[0][4]).toBe(stage);
      }
    });

    // The sole exclusion: "AI interview" is where every candidate starts, so
    // there is no move TO it worth announcing.
    it("never emails about a move to the AI interview stage", async () => {
      mockFindUnique.mockResolvedValue({ ...invite(), sessionId: "sess-1", status: "STARTED" });
      mockSessionFindUnique.mockResolvedValue({ status: "IN_PROGRESS" });
      mockUpdate.mockResolvedValue({ stage: "INTERVIEW", stageUpdatedAt: new Date() });

      const res = await POST(
        actionRequest("set-stage", { stage: "INTERVIEW", notifyCandidate: true }),
        makeContext("invite-1")
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ notified: false });
      expect(mockSendStageEmail).not.toHaveBeenCalled();
    });

    // The move is still correct if the email bounced; the UI reports it so
    // nobody believes a candidate was told something they never received.
    it("still applies the stage change when the email fails, and reports it", async () => {
      mockSendStageEmail.mockResolvedValue({ success: false });

      const res = await POST(
        actionRequest("set-stage", { stage: "REJECTED", notifyCandidate: true }),
        makeContext("invite-1")
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ stage: "REJECTED", notified: false });
      expect(mockUpdate).toHaveBeenCalled();
    });

    it("survives the email throwing rather than failing the whole move", async () => {
      mockSendStageEmail.mockRejectedValue(new Error("provider exploded"));

      const res = await POST(
        actionRequest("set-stage", { stage: "REJECTED", notifyCandidate: true }),
        makeContext("invite-1")
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ notified: false });
    });

    it("caps an over-long recruiter note instead of rejecting the move", async () => {
      await POST(
        actionRequest("set-stage", { stage: "REJECTED", notifyCandidate: true, candidateMessage: "x".repeat(5000) }),
        makeContext("invite-1")
      );

      expect(String(mockSendStageEmail.mock.calls[0][6]).length).toBe(2000);
    });
  });
});
