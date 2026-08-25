import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/app/md/home/route", () => ({ GET: vi.fn() }));
vi.mock("@/app/md/about/route", () => ({ GET: vi.fn() }));
vi.mock("@/app/md/opportunities/route", () => ({ GET: vi.fn() }));
vi.mock("@/app/md/opportunities/[id]/route", () => ({ GET: vi.fn() }));

import { isMarkdownEligible, markdownResponseFor } from "@/lib/markdown-negotiation";
import { GET as getHome } from "@/app/md/home/route";
import { GET as getAbout } from "@/app/md/about/route";
import { GET as getOpportunities } from "@/app/md/opportunities/route";
import { GET as getOpportunity } from "@/app/md/opportunities/[id]/route";

const mockHome = getHome as unknown as ReturnType<typeof vi.fn>;
const mockAbout = getAbout as unknown as ReturnType<typeof vi.fn>;
const mockOpportunities = getOpportunities as unknown as ReturnType<typeof vi.fn>;
const mockOpportunity = getOpportunity as unknown as ReturnType<typeof vi.fn>;

describe("isMarkdownEligible", () => {
  it("is eligible for the homepage, about, and opportunities listing", () => {
    expect(isMarkdownEligible("/")).toBe(true);
    expect(isMarkdownEligible("/about")).toBe(true);
    expect(isMarkdownEligible("/opportunities")).toBe(true);
  });

  it("is eligible for any opportunity detail page", () => {
    expect(isMarkdownEligible("/opportunities/abc123")).toBe(true);
    expect(isMarkdownEligible("/opportunities/some-slug")).toBe(true);
  });

  it("is not eligible for a nested opportunities path or unrelated pages", () => {
    expect(isMarkdownEligible("/opportunities/abc/sub")).toBe(false);
    expect(isMarkdownEligible("/pricing")).toBe(false);
    expect(isMarkdownEligible("/app/dashboard")).toBe(false);
    expect(isMarkdownEligible("/")).toBe(true); // sanity check root still true
  });
});

describe("markdownResponseFor", () => {
  beforeEach(() => vi.clearAllMocks());

  it("dispatches / to the home route handler with no arguments", async () => {
    mockHome.mockResolvedValue(new Response("home"));
    const req = new Request("https://example.com/");
    await markdownResponseFor(req, "/");
    expect(mockHome).toHaveBeenCalledWith();
  });

  it("dispatches /about to the about route handler", async () => {
    mockAbout.mockResolvedValue(new Response("about"));
    const req = new Request("https://example.com/about");
    await markdownResponseFor(req, "/about");
    expect(mockAbout).toHaveBeenCalledWith();
  });

  it("dispatches /opportunities to the opportunities route handler", async () => {
    mockOpportunities.mockResolvedValue(new Response("list"));
    const req = new Request("https://example.com/opportunities");
    await markdownResponseFor(req, "/opportunities");
    expect(mockOpportunities).toHaveBeenCalledWith();
  });

  it("dispatches /opportunities/{id} to the detail route handler with the extracted id", async () => {
    mockOpportunity.mockResolvedValue(new Response("detail"));
    const req = new Request("https://example.com/opportunities/opp-42");
    await markdownResponseFor(req, "/opportunities/opp-42");
    expect(mockOpportunity).toHaveBeenCalledTimes(1);
    const [passedReq, ctx] = mockOpportunity.mock.calls[0];
    expect(passedReq).toBe(req);
    await expect(ctx.params).resolves.toEqual({ id: "opp-42" });
  });

  it("returns the exact Response object the route handler produced (no rewrite involved)", async () => {
    const response = new Response("# Hello", { status: 200 });
    mockHome.mockResolvedValue(response);
    const req = new Request("https://example.com/");
    const result = await markdownResponseFor(req, "/");
    expect(result).toBe(response);
  });

  it("returns null for a path with no markdown representation", async () => {
    const req = new Request("https://example.com/pricing");
    const result = await markdownResponseFor(req, "/pricing");
    expect(result).toBeNull();
    expect(mockHome).not.toHaveBeenCalled();
    expect(mockAbout).not.toHaveBeenCalled();
    expect(mockOpportunities).not.toHaveBeenCalled();
    expect(mockOpportunity).not.toHaveBeenCalled();
  });
});
