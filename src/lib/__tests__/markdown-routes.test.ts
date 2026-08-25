import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    opportunity: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), groupBy: vi.fn() },
    application: { count: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

import { prisma } from "@/lib/prisma";
import { GET as getHome } from "@/app/api/markdown/home/route";
import { GET as getAbout } from "@/app/api/markdown/about/route";
import { GET as getOpportunities } from "@/app/api/markdown/opportunities/route";
import { GET as getOpportunity } from "@/app/api/markdown/opportunities/[id]/route";

const mockedFindMany = prisma.opportunity.findMany as unknown as ReturnType<typeof vi.fn>;
const mockedFindUnique = prisma.opportunity.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedUpdate = prisma.opportunity.update as unknown as ReturnType<typeof vi.fn>;

const sampleOpportunity = {
  id: "opp-1",
  title: "Chevening Scholarship",
  organization: "UK Government",
  category: "SCHOLARSHIP",
  status: "PUBLISHED",
  description: "**Fully funded** master's scholarship.\n- UK universities\n- All fields",
  eligibility: "Open to all Commonwealth citizens.",
  howToApply: "Apply via the Chevening website.",
  applyUrl: "https://chevening.org/apply",
  deadline: new Date("2027-01-15"),
  country: "United Kingdom",
  remote: false,
  funding: "Fully Funded",
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryPeriod: null,
};

describe("/api/markdown/home", () => {
  beforeEach(() => vi.clearAllMocks());

  it("serves a markdown document with the expected content-negotiation headers", async () => {
    mockedFindMany.mockResolvedValue([sampleOpportunity]);
    (prisma.opportunity.groupBy as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { category: "SCHOLARSHIP", _count: 1 },
    ]);
    (prisma.$queryRaw as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([{ country: "United Kingdom" }]);
    (prisma.application.count as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(5);
    const res = await getHome();
    expect(res.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(res.headers.get("Vary")).toBe("Accept, Accept-Encoding");
    const body = await res.text();
    expect(body).toContain("# NextLevel Hub");
    expect(body).toContain("[Chevening Scholarship](/opportunities/opp-1)");
    expect(body).toContain("[Sitemap](/sitemap.xml)");
    expect(body).toContain("[llms.txt](/llms.txt)");
  });
});

describe("/api/markdown/about", () => {
  it("serves static markdown mirroring the About page copy", async () => {
    const res = await getAbout();
    expect(res.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    const body = await res.text();
    expect(body).toContain("# Built for people going somewhere.");
  });
});

describe("/api/markdown/opportunities", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lists open opportunities as markdown links", async () => {
    mockedFindMany.mockResolvedValue([sampleOpportunity]);
    const res = await getOpportunities();
    const body = await res.text();
    expect(body).toContain("### [Chevening Scholarship](/opportunities/opp-1)");
    expect(body).toContain("Closes:");
  });

  it("handles an empty result set without throwing", async () => {
    mockedFindMany.mockResolvedValue([]);
    const res = await getOpportunities();
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("No opportunities published yet.");
  });
});

describe("/api/markdown/opportunities/[id]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders the full opportunity as markdown, passing the description through unmodified", async () => {
    mockedFindUnique.mockResolvedValue(sampleOpportunity);
    mockedUpdate.mockResolvedValue({});
    const res = await getOpportunity(new Request("https://example.com"), { params: Promise.resolve({ id: "opp-1" }) });
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("# Chevening Scholarship");
    expect(body).toContain("**Organization:** UK Government");
    expect(body).toContain("Fully funded");
    expect(body).toContain("[Apply on the source site](https://chevening.org/apply)");
  });

  it("returns a 404 markdown body for a missing opportunity", async () => {
    mockedFindUnique.mockResolvedValue(null);
    const res = await getOpportunity(new Request("https://example.com"), { params: Promise.resolve({ id: "missing" }) });
    expect(res.status).toBe(404);
    const body = await res.text();
    expect(body).toContain("# Opportunity not found");
    expect(body).toContain("[Browse opportunities](/opportunities)");
  });

  it("returns a 404 markdown body for an unpublished opportunity", async () => {
    mockedFindUnique.mockResolvedValue({ ...sampleOpportunity, status: "AI_DRAFT" });
    const res = await getOpportunity(new Request("https://example.com"), { params: Promise.resolve({ id: "opp-1" }) });
    expect(res.status).toBe(404);
  });
});
