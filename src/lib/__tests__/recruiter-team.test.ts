import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockFindMany } = vi.hoisted(() => ({ mockFindMany: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: { recruiterTeamMember: { findMany: mockFindMany } } }));

import {
  getTeamContext,
  hasFullTeamAccess,
  normalizeTeamAccessLevel,
  TEAM_ACCESS_FULL,
  TEAM_ACCESS_VIEWER,
} from "@/lib/recruiter-team";

describe("recruiter team access levels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("normalizes legacy MEMBER to FULL and rejects unknown levels", () => {
    expect(normalizeTeamAccessLevel("FULL")).toBe("FULL");
    expect(normalizeTeamAccessLevel("MEMBER")).toBe("FULL");
    expect(normalizeTeamAccessLevel("VIEWER")).toBe("VIEWER");
    expect(normalizeTeamAccessLevel("ADMIN")).toBeNull();
    expect(normalizeTeamAccessLevel(undefined)).toBeNull();
  });

  it("treats FULL and legacy MEMBER as invite-capable, but not VIEWER", () => {
    expect(hasFullTeamAccess("FULL")).toBe(true);
    expect(hasFullTeamAccess("MEMBER")).toBe(true);
    expect(hasFullTeamAccess("VIEWER")).toBe(false);
    expect(hasFullTeamAccess(null)).toBe(false);
  });

  it("gives an owner full access and team management", async () => {
    mockFindMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    const team = await getTeamContext("owner-1");

    expect(team).toMatchObject({
      visibleRecruiterIds: ["owner-1"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: true,
      canManageTeam: true,
    });
  });

  it("gives a FULL member candidate invites but not team management", async () => {
    mockFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ownerRecruiterId: "owner-1", accessLevel: TEAM_ACCESS_FULL }])
      .mockResolvedValueOnce([]);

    const team = await getTeamContext("member-1");

    expect(team).toMatchObject({
      visibleRecruiterIds: ["member-1", "owner-1"],
      ownerRecruiterId: "owner-1",
      canInviteCandidates: true,
      canManageTeam: false,
    });
  });

  it("keeps a legacy MEMBER invite-capable", async () => {
    mockFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ownerRecruiterId: "owner-1", accessLevel: "MEMBER" }])
      .mockResolvedValueOnce([]);

    const team = await getTeamContext("member-1");

    expect(team.canInviteCandidates).toBe(true);
  });

  it("makes a VIEWER read-only", async () => {
    mockFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ownerRecruiterId: "owner-1", accessLevel: TEAM_ACCESS_VIEWER }])
      .mockResolvedValueOnce([]);

    const team = await getTeamContext("member-1");

    expect(team).toMatchObject({
      canInviteCandidates: false,
      canManageTeam: false,
    });
  });

  it("includes sibling members' candidate results for a FULL member", async () => {
    mockFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ownerRecruiterId: "owner-1", accessLevel: TEAM_ACCESS_FULL }])
      .mockResolvedValueOnce([
        { memberUserId: "member-1" },
        { memberUserId: "member-2" },
        { memberUserId: "member-3" },
      ]);

    const team = await getTeamContext("member-1");

    expect(team.visibleRecruiterIds).toEqual(expect.arrayContaining(["owner-1", "member-1", "member-2", "member-3"]));
    expect(team.canInviteCandidates).toBe(true);
  });

  it("honours FULL access from any workspace even when another is VIEWER", async () => {
    mockFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { ownerRecruiterId: "owner-1", accessLevel: TEAM_ACCESS_VIEWER },
        { ownerRecruiterId: "owner-2", accessLevel: TEAM_ACCESS_FULL },
      ])
      .mockResolvedValueOnce([{ memberUserId: "member-9" }]);

    const team = await getTeamContext("member-1");

    expect(team.canInviteCandidates).toBe(true);
    expect(team.visibleRecruiterIds).toEqual(expect.arrayContaining(["member-1", "owner-1", "owner-2", "member-9"]));
  });
});
