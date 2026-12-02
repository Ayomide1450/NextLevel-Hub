import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockTeamFindMany } = vi.hoisted(() => ({ mockTeamFindMany: vi.fn() }));

vi.mock("@/lib/prisma", () => ({
  prisma: { recruiterTeamMember: { findMany: mockTeamFindMany } },
}));

import {
  getApplicantAccess,
  canManageApplicantsOf,
  manageableOpportunityFilter,
} from "@/lib/recruiter-applicant-access";

type Row = { ownerRecruiterId: string; memberUserId: string; accessLevel: string };

/**
 * getTeamContext issues three different findMany queries against the same
 * model (workspaces I own, workspaces I belong to, my siblings in those).
 * A stub that answers all three identically makes a member look like an
 * owner, so this routes each query by its `where` — the distinction between
 * owner and member is the whole thing under test.
 */
function withTeam(rows: Row[]) {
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

describe("getApplicantAccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    withTeam([]);
  });

  // A recruiter with no team must behave exactly as it did before teams
  // existed — this is the regression that would silently widen or narrow
  // every applicant query in the app.
  it("falls back to just the caller when there is no team", async () => {
    const access = await getApplicantAccess("rec-1");

    expect(access.manageableRecruiterIds).toEqual(["rec-1"]);
    expect(access.isTeamWide).toBe(false);
  });

  it("includes the whole workspace for an owner", async () => {
    withTeam([{ ownerRecruiterId: "rec-1", memberUserId: "rec-2", accessLevel: "FULL" }]);

    const access = await getApplicantAccess("rec-1");

    expect(access.manageableRecruiterIds).toEqual(expect.arrayContaining(["rec-1", "rec-2"]));
    expect(access.isTeamWide).toBe(true);
  });

  // The headline behaviour: a full-access member reaches the owner's
  // applicants. Before this module every applicant route compared
  // opportunity.submittedBy to the caller, so a teammate could read a
  // candidate's interview report and then not touch the application it came
  // from — half a pipeline.
  it("gives a full-access member the owner's postings", async () => {
    withTeam([{ ownerRecruiterId: "owner-1", memberUserId: "member-1", accessLevel: "FULL" }]);

    const access = await getApplicantAccess("member-1");

    expect(access.manageableRecruiterIds).toContain("owner-1");
    expect(canManageApplicantsOf("owner-1", access)).toBe(true);
  });

  // VIEWER is the one place this rule deliberately differs from the
  // interview surface: a viewer may read candidate reports, but the applicant
  // card is almost entirely writes that email the candidate.
  it("keeps a VIEWER out of the workspace's applicants", async () => {
    withTeam([{ ownerRecruiterId: "owner-1", memberUserId: "viewer-1", accessLevel: "VIEWER" }]);

    const access = await getApplicantAccess("viewer-1");

    expect(access.manageableRecruiterIds).toEqual(["viewer-1"]);
    expect(access.isTeamWide).toBe(false);
    expect(canManageApplicantsOf("owner-1", access)).toBe(false);
  });

  // Legacy MEMBER rows predate the FULL/VIEWER split and mean full access —
  // treating them as viewers would silently demote every existing teammate.
  it("treats a legacy MEMBER as full access", async () => {
    withTeam([{ ownerRecruiterId: "owner-1", memberUserId: "member-1", accessLevel: "MEMBER" }]);

    const access = await getApplicantAccess("member-1");

    expect(canManageApplicantsOf("owner-1", access)).toBe(true);
  });
});

describe("canManageApplicantsOf", () => {
  const access = { manageableRecruiterIds: ["rec-1", "rec-2"], isTeamWide: true };

  it("admits a posting owned by anyone in the workspace", () => {
    expect(canManageApplicantsOf("rec-2", access)).toBe(true);
  });

  it("refuses an outsider's posting", () => {
    expect(canManageApplicantsOf("rec-9", access)).toBe(false);
  });

  // Opportunity.submittedBy is nullable for admin-created listings. Without
  // this guard a `null === null` comparison — or an ids array that somehow
  // contained a null — would hand every recruiter the applicants to every
  // admin-posted opportunity.
  it("refuses a posting with no recruiter behind it", () => {
    expect(canManageApplicantsOf(null, access)).toBe(false);
    expect(canManageApplicantsOf(undefined, access)).toBe(false);
  });
});

describe("manageableOpportunityFilter", () => {
  it("filters on every id in the access", () => {
    expect(manageableOpportunityFilter({ manageableRecruiterIds: ["a", "b"], isTeamWide: true })).toEqual({
      submittedBy: { in: ["a", "b"] },
    });
  });
});
