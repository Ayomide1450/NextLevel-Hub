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

import { resolveCompanySender } from "@/lib/company-sender";

function user(email: string, replyTo: string | null, logo: string | null = null) {
  return { email, profile: { companyReplyToEmail: replyTo, companyLogoUrl: logo } };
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
