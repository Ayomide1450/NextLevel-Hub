import { describe, it, expect, beforeEach, vi } from "vitest";

const {
  mockInviteFindFirst,
  mockInviteCreate,
  mockAppFindUnique,
  mockTeamFindMany,
  mockInviteUpdate,
  mockUserFindUnique,
  mockUserFindMany,
} = vi.hoisted(() => ({
  mockInviteFindFirst: vi.fn(),
  mockInviteCreate: vi.fn(),
  mockAppFindUnique: vi.fn(),
  mockTeamFindMany: vi.fn(),
  mockInviteUpdate: vi.fn(),
  mockUserFindUnique: vi.fn(),
  mockUserFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    interviewInvite: { findFirst: mockInviteFindFirst, create: mockInviteCreate, update: mockInviteUpdate },
    application: { findUnique: mockAppFindUnique },
    recruiterTeamMember: { findMany: mockTeamFindMany },
    user: { findUnique: mockUserFindUnique, findMany: mockUserFindMany },
  },
}));

import { ensureInviteForApplication } from "@/lib/applicant-assessment-invite";

/**
 * getTeamContext asks the same model three different questions (workspaces I
 * own, workspaces I belong to, my siblings in those), so a stub answering all
 * three identically makes a member indistinguishable from an owner. Route by
 * `where` instead — the member/owner distinction is what these tests are for.
 */
function withTeam(rows: { ownerRecruiterId: string; memberUserId: string; accessLevel: string }[]) {
  mockTeamFindMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
    if (typeof where.ownerRecruiterId === "string") {
      return rows.filter((r) => r.ownerRecruiterId === where.ownerRecruiterId);
    }
    if (typeof where.memberUserId === "string") {
      return rows.filter((r) => r.memberUserId === where.memberUserId);
    }
    const owners = (where.ownerRecruiterId as { in?: string[] } | undefined)?.in ?? [];
    return rows.filter((r) => owners.includes(r.ownerRecruiterId));
  });
}

function application(overrides: Record<string, unknown> = {}) {
  return {
    id: "app-1",
    user: { name: "Ada Lovelace", email: "ada@example.com" },
    opportunity: {
      id: "opp-1",
      title: "Backend Engineer",
      organization: "Verisca",
      description: "Build things.",
      submittedBy: "rec-1",
    },
    ...overrides,
  };
}

describe("ensureInviteForApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInviteCreate.mockImplementation(async () => ({ id: "invite-new" }));
    mockAppFindUnique.mockResolvedValue(application());
    mockInviteUpdate.mockResolvedValue({});
    // A verified recruiter at "Verisca" unless a test says otherwise. The
    // invite's company name is resolved from here, not from the posting.
    mockUserFindUnique.mockResolvedValue({
      role: "RECRUITER",
      name: "Sam Recruiter",
      profile: { company: "Verisca", companyVerified: true },
    });
    mockUserFindMany.mockResolvedValue([]);
    withTeam([]); // solo recruiter unless a test says otherwise
  });

  // The reported bug. The posting's `organization` is free text the recruiter
  // typed, verified by nobody, and it used to be stamped onto the invite —
  // from where it became the From display name, letterhead and signature on
  // every email this candidate received, including the final interview one. A
  // recruiter at Verisca holding a posting for another organisation therefore
  // emailed candidates as that organisation, from our sending domain.
  it("stamps the verified company, not the posting's free-text organisation", async () => {
    mockInviteFindFirst.mockResolvedValue(null);
    mockAppFindUnique.mockResolvedValue(
      application({
        opportunity: {
          id: "opp-1",
          title: "Backend Engineer",
          organization: "University of Toronto",
          description: "Build things.",
          submittedBy: "rec-1",
        },
      })
    );

    await ensureInviteForApplication("app-1", "rec-1");

    expect(mockInviteCreate.mock.calls[0][0].data.companyName).toBe("Verisca");
  });

  // Not a silent "A hiring company": these routes are verified-gated, so this
  // means something upstream changed, and the candidate seeing the posting's
  // own name is a better failure than a placeholder.
  it("falls back to the posting's organisation when no verified company resolves", async () => {
    mockInviteFindFirst.mockResolvedValue(null);
    mockAppFindUnique.mockResolvedValue(
      application({
        opportunity: {
          id: "opp-1",
          title: "Backend Engineer",
          organization: "University of Toronto",
          description: "Build things.",
          submittedBy: "rec-1",
        },
      })
    );
    mockUserFindUnique.mockResolvedValue({
      role: "RECRUITER",
      name: "Sam Recruiter",
      profile: { company: "Verisca", companyVerified: false },
    });

    await ensureInviteForApplication("app-1", "rec-1");

    expect(mockInviteCreate.mock.calls[0][0].data.companyName).toBe("University of Toronto");
  });

  // The gap this closes: without an invite there is no way to send an
  // applicant an assessment at all, because CandidateAssessment is keyed on
  // InterviewInvite.
  it("creates an invite for an applicant who has none", async () => {
    mockInviteFindFirst.mockResolvedValue(null);

    const result = await ensureInviteForApplication("app-1", "rec-1");

    expect(result).toEqual({ ok: true, inviteId: "invite-new", created: true });
    const data = mockInviteCreate.mock.calls[0][0].data;
    expect(data.applicationId).toBe("app-1");
    expect(data.candidateEmail).toBe("ada@example.com");
    expect(data.stage).toBe("ASSESSMENT");
  });

  // Idempotent, so advancing the same applicant twice does not duplicate
  // them in the recruiter's pipeline — which is the exact problem the manual
  // workaround caused.
  it("reuses the existing invite instead of making a second one", async () => {
    mockInviteFindFirst.mockResolvedValue({ id: "invite-existing" });

    const result = await ensureInviteForApplication("app-1", "rec-1");

    expect(result).toEqual({ ok: true, inviteId: "invite-existing", created: false });
    expect(mockInviteCreate).not.toHaveBeenCalled();
  });

  // Minting an invite creates an assessment and emails a stranger, so it is
  // gated on owning the POSTING, like every other applicant route.
  it("refuses an applicant to someone else's posting", async () => {
    mockInviteFindFirst.mockResolvedValue(null);
    mockAppFindUnique.mockResolvedValue(
      application({ opportunity: { ...application().opportunity, submittedBy: "other-rec" } })
    );

    const result = await ensureInviteForApplication("app-1", "rec-1");

    expect(result).toEqual({ ok: false, reason: "FORBIDDEN" });
    expect(mockInviteCreate).not.toHaveBeenCalled();
  });

  // A shim invite must never look like a live interview invitation in the
  // recruiter's list — nothing was emailed from here.
  it("does not claim an email was sent", async () => {
    mockInviteFindFirst.mockResolvedValue(null);

    await ensureInviteForApplication("app-1", "rec-1");

    expect(mockInviteCreate.mock.calls[0][0].data.emailSentAt).toBeUndefined();
  });

  // Two concurrent sends hit the (recruiterId, applicationId) unique index;
  // the loser must resolve to the winner's invite, not report a failure.
  it("resolves to the winning invite when it loses the unique-index race", async () => {
    mockInviteFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "invite-winner" });
    mockInviteCreate.mockRejectedValue(new Error("unique constraint"));

    const result = await ensureInviteForApplication("app-1", "rec-1");

    expect(result).toEqual({ ok: true, inviteId: "invite-winner", created: false });
  });

  // The unique index is (recruiterId, applicationId), so a colleague would
  // satisfy it with a SECOND shim invite for the same person — producing the
  // duplicate this module exists to prevent. The pre-read must therefore look
  // across the workspace, not just the caller.
  it("reuses a teammate's shim invite instead of minting a second one", async () => {
    // rec-1 owns a workspace containing rec-2.
    withTeam([{ ownerRecruiterId: "rec-1", memberUserId: "rec-2", accessLevel: "FULL" }]);
    mockInviteFindFirst.mockResolvedValue({ id: "invite-from-teammate" });

    const result = await ensureInviteForApplication("app-1", "rec-1");

    expect(result).toEqual({ ok: true, inviteId: "invite-from-teammate", created: false });
    expect(mockInviteCreate).not.toHaveBeenCalled();
    expect(mockInviteFindFirst.mock.calls[0][0].where.recruiterId).toEqual({
      in: expect.arrayContaining(["rec-1", "rec-2"]),
    });
  });

  // The point of the whole change: a full-access colleague can assess an
  // applicant to the workspace owner's posting.
  it("lets a full-access teammate assess the owner's applicant", async () => {
    // rec-2 is a FULL member of rec-1's workspace; the posting is rec-1's.
    withTeam([{ ownerRecruiterId: "rec-1", memberUserId: "rec-2", accessLevel: "FULL" }]);
    mockInviteFindFirst.mockResolvedValue(null);

    const result = await ensureInviteForApplication("app-1", "rec-2");

    expect(result).toEqual({ ok: true, inviteId: "invite-new", created: true });
  });

  // The shim lookup cannot use LIVE_INVITE_SCOPE: (recruiterId,
  // applicationId) is unique, so a deleted row occupies the key and
  // filtering it out would find nothing, fail to create, then re-read
  // nothing — a permanent "could not be found" for anyone whose interview
  // was ever deleted. Reusing it silently is no better: the applicants page
  // only renders assessments whose invite is live, so the test would be
  // created, emailed, and invisible, and the card would offer to send
  // another on every click.
  it("revives a soft-deleted shim invite rather than reusing it invisibly", async () => {
    mockInviteFindFirst.mockResolvedValue({ id: "invite-deleted", deletedAt: new Date(), status: "REVOKED" });

    const result = await ensureInviteForApplication("app-1", "rec-1");

    expect(result).toEqual({ ok: true, inviteId: "invite-deleted", created: false });
    expect(mockInviteCreate).not.toHaveBeenCalled();
    const data = mockInviteUpdate.mock.calls[0][0].data;
    expect(data.deletedAt).toBeNull();
    // A purge leaves status REVOKED, which would keep the revived invite
    // switched off.
    expect(data.status).toBe("PENDING");
  });

  it("leaves a live shim invite untouched", async () => {
    mockInviteFindFirst.mockResolvedValue({ id: "invite-live", deletedAt: null, status: "PENDING" });

    const result = await ensureInviteForApplication("app-1", "rec-1");

    expect(result).toEqual({ ok: true, inviteId: "invite-live", created: false });
    expect(mockInviteUpdate).not.toHaveBeenCalled();
  });

  it("reports a missing application rather than throwing", async () => {
    mockInviteFindFirst.mockResolvedValue(null);
    mockAppFindUnique.mockResolvedValue(null);

    expect(await ensureInviteForApplication("nope", "rec-1")).toEqual({
      ok: false,
      reason: "NOT_FOUND",
    });
  });
});
