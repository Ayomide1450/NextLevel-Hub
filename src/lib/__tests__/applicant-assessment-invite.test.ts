import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockInviteFindFirst, mockInviteCreate, mockAppFindUnique } = vi.hoisted(() => ({
  mockInviteFindFirst: vi.fn(),
  mockInviteCreate: vi.fn(),
  mockAppFindUnique: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    interviewInvite: { findFirst: mockInviteFindFirst, create: mockInviteCreate },
    application: { findUnique: mockAppFindUnique },
  },
}));

import { ensureInviteForApplication } from "@/lib/applicant-assessment-invite";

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

  it("reports a missing application rather than throwing", async () => {
    mockInviteFindFirst.mockResolvedValue(null);
    mockAppFindUnique.mockResolvedValue(null);

    expect(await ensureInviteForApplication("nope", "rec-1")).toEqual({
      ok: false,
      reason: "NOT_FOUND",
    });
  });
});
