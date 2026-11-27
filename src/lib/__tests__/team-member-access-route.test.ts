import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockGetVerifiedUserId, mockResolveVerifiedCompany, mockGetTeamContext, mockCheckRateLimit, mockUpdateMany } = vi.hoisted(() => ({
  mockGetVerifiedUserId: vi.fn(),
  mockResolveVerifiedCompany: vi.fn(),
  mockGetTeamContext: vi.fn(),
  mockCheckRateLimit: vi.fn(),
  mockUpdateMany: vi.fn(),
}));

vi.mock("@/lib/auth-helpers", () => ({ getVerifiedUserId: mockGetVerifiedUserId }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mockCheckRateLimit }));
vi.mock("@/lib/prisma", () => ({ prisma: { recruiterTeamMember: { updateMany: mockUpdateMany } } }));
vi.mock("@/lib/recruiter-team", () => ({
  getTeamContext: mockGetTeamContext,
  resolveVerifiedCompany: mockResolveVerifiedCompany,
  normalizeTeamAccessLevel: (value: unknown) => {
    if (value === "FULL" || value === "MEMBER") return "FULL";
    if (value === "VIEWER") return "VIEWER";
    return null;
  },
}));

import { PATCH } from "@/app/api/recruiter/team/[memberId]/route";

function makeContext(memberId: string) {
  return { params: Promise.resolve({ memberId }) };
}

function body(accessLevel: unknown) {
  return new Request("https://example.com/api/recruiter/team/member-2", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessLevel }),
  });
}

describe("PATCH /api/recruiter/team/[memberId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetVerifiedUserId.mockResolvedValue("owner-1");
    mockResolveVerifiedCompany.mockResolvedValue({ ok: true, companyName: "Acme", ownerRecruiterId: "owner-1" });
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["owner-1", "member-2"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: true,
      canManageTeam: true,
    });
    mockCheckRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
    mockUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("rejects an unauthenticated caller before touching the database", async () => {
    mockGetVerifiedUserId.mockResolvedValue(null);
    const res = await PATCH(body("FULL"), makeContext("member-2"));

    expect(res.status).toBe(401);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it("rejects a non-owner before touching the database", async () => {
    mockGetTeamContext.mockResolvedValue({
      visibleRecruiterIds: ["owner-1", "member-2"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: false,
      canManageTeam: false,
    });
    const res = await PATCH(body("FULL"), makeContext("member-2"));

    expect(res.status).toBe(403);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it("rejects an unknown access level", async () => {
    const res = await PATCH(body("ADMIN"), makeContext("member-2"));

    expect(res.status).toBe(400);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it("does not update a member outside the caller's workspace", async () => {
    mockUpdateMany.mockResolvedValue({ count: 0 });
    const res = await PATCH(body("FULL"), makeContext("someone-else"));

    expect(res.status).toBe(404);
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { id: "someone-else", ownerRecruiterId: "owner-1" },
      data: { accessLevel: "FULL" },
    });
  });

  it("upgrades a view-only member to FULL", async () => {
    const res = await PATCH(body("FULL"), makeContext("member-2"));

    expect(res.status).toBe(200);
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { id: "member-2", ownerRecruiterId: "owner-1" },
      data: { accessLevel: "FULL" },
    });
    expect(await res.json()).toEqual({ id: "member-2", accessLevel: "FULL" });
  });
});
