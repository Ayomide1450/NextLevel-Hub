import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockUserFindUnique, mockTeamFindFirst } = vi.hoisted(() => ({
  mockUserFindUnique: vi.fn(),
  mockTeamFindFirst: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mockUserFindUnique },
    recruiterTeamMember: { findFirst: mockTeamFindFirst },
  },
}));

import { resolveCompanySender, brandedCompanyName } from "@/lib/company-sender";

function user(
  email: string,
  replyTo: string | null,
  logo: string | null = null,
  company: string | null = null,
  companyVerified = false
) {
  return {
    email,
    profile: { companyReplyToEmail: replyTo, companyLogoUrl: logo, company, companyVerified },
  };
}

describe("resolveCompanySender", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTeamFindFirst.mockResolvedValue(null);
  });

  it("uses the recruiter's own company inbox when they have no team", async () => {
    mockUserFindUnique.mockResolvedValue(user("solo@acme.com", "hello@acme.com"));

    const sender = await resolveCompanySender("solo-1");

    expect(mockUserFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "solo-1" } })
    );
    expect(sender.replyTo).toBe("hello@acme.com");
  });

  // The bug this guards: a member's invite carries the member's id, but the
  // email must speak for the company, so replies follow the workspace owner's
  // configured inbox (e.g. hello@verisca.org), not the member's account email.
  it("resolves a team member's invite to the workspace owner's company inbox", async () => {
    mockTeamFindFirst
      .mockResolvedValueOnce(null) // member owns nothing
      .mockResolvedValueOnce({ ownerRecruiterId: "owner-1" }); // but belongs to owner-1
    mockUserFindUnique.mockResolvedValue(user("owner@verisca.org", "hello@verisca.org"));

    const sender = await resolveCompanySender("member-2");

    expect(mockUserFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "owner-1" } })
    );
    expect(sender.replyTo).toBe("hello@verisca.org");
  });

  it("owner wins over membership when a recruiter both owns and belongs to workspaces", async () => {
    mockTeamFindFirst.mockResolvedValueOnce({ memberUserId: "mate-1" }); // owns a team
    mockUserFindUnique.mockResolvedValue(user("boss@acme.com", "hello@acme.com"));

    await resolveCompanySender("boss-1");

    expect(mockUserFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "boss-1" } })
    );
  });

  it("falls back to the workspace owner's account email when no company inbox is set", async () => {
    mockTeamFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ ownerRecruiterId: "owner-1" });
    mockUserFindUnique.mockResolvedValue(user("owner@verisca.org", null));

    const sender = await resolveCompanySender("member-2");

    expect(sender.replyTo).toBe("owner@verisca.org");
  });

  it("carries the owner's company logo", async () => {
    mockTeamFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ ownerRecruiterId: "owner-1" });
    mockUserFindUnique.mockResolvedValue(user("owner@verisca.org", "hello@verisca.org", "https://cdn/acme.png"));

    const sender = await resolveCompanySender("member-2");

    expect(sender.logoUrl).toBe("https://cdn/acme.png");
  });

  it("carries the owner's verified company name", async () => {
    mockUserFindUnique.mockResolvedValue(user("boss@acme.com", null, null, "Acme Ltd", true));

    const sender = await resolveCompanySender("boss-1");

    expect(sender.companyName).toBe("Acme Ltd");
  });

  // The incident this pins. Profile.company is self-asserted until a human
  // reviews it, so an unreviewed name must never become the From display
  // name on mail leaving our sending domain.
  it("withholds an unverified company name", async () => {
    mockUserFindUnique.mockResolvedValue(user("boss@acme.com", null, null, "Harvard University", false));

    const sender = await resolveCompanySender("boss-1");

    expect(sender.companyName).toBeNull();
  });

  // Picking between several workspaces must be stable: an unordered findFirst
  // let the company a candidate's email came from vary between sends.
  it("resolves multiple memberships in a fixed order", async () => {
    mockTeamFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ ownerRecruiterId: "owner-1" });
    mockUserFindUnique.mockResolvedValue(user("owner@verisca.org", null, null, "Verisca", true));

    await resolveCompanySender("member-2");

    expect(mockTeamFindFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: { createdAt: "asc" } })
    );
  });

  // Fail-open: a missing table / DB hiccup in the team lookup must not break
  // the send — fall back to resolving the recruiter directly.
  it("falls back to the recruiter's own profile if the team lookup throws", async () => {
    mockTeamFindFirst.mockRejectedValue(new Error("boom"));
    mockUserFindUnique.mockResolvedValue(user("member@verisca.org", "hello@verisca.org"));

    const sender = await resolveCompanySender("member-2");

    expect(mockUserFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "member-2" } })
    );
    expect(sender.replyTo).toBe("hello@verisca.org");
  });
});

describe("brandedCompanyName", () => {
  it("prefers the verified company over the name stored on the record", () => {
    expect(brandedCompanyName({ companyName: "Verisca" }, "University of Toronto")).toBe("Verisca");
  });

  // The reported bug, in one assertion: an invite minted from a job
  // application was stamped with the posting's free-text organisation, and
  // that string became the From name, letterhead and signature on the final
  // interview email. The verified company has to win.
  it("does not let a posting's free-text organisation brand the email", () => {
    const sender = { companyName: "Verisca" };
    expect(brandedCompanyName(sender, "University of Toronto")).not.toContain("Toronto");
  });

  // Null is "we have no verified name", not "use nothing" — falling through to
  // the stored name beats sending as "A hiring company".
  it("falls back to the stored name when no verified one exists", () => {
    expect(brandedCompanyName({ companyName: null }, "Verisca")).toBe("Verisca");
    expect(brandedCompanyName({ companyName: "   " }, "Verisca")).toBe("Verisca");
  });
});
