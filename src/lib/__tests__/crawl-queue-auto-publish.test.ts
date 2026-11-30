import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    opportunity: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    rawCrawlResult: { update: vi.fn() },
    opportunityChange: { createMany: vi.fn() },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  },
}));

vi.mock("@/lib/ai", () => ({
  generateJson: vi.fn(),
}));

vi.mock("@/lib/opportunity-dedup", () => ({
  findMatchingOpportunity: vi.fn(),
}));

vi.mock("@/lib/validate-external-url", () => ({
  validateExternalUrl: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/lib/vector-search", () => ({
  updateOpportunityEmbedding: vi.fn(async () => {}),
}));

vi.mock("@/lib/notification-engine", () => ({
  notifyInstantSubscribers: vi.fn(async () => {}),
}));

vi.mock("@/lib/cache", () => ({
  invalidateCache: vi.fn(async () => {}),
  CACHE_KEYS: { FEATURED_OPPORTUNITIES: "cache:opportunities:featured", TRENDING_OPPORTUNITIES: "cache:opportunities:trending" },
}));

vi.mock("@/lib/error-log", () => ({
  logError: vi.fn(),
}));

import { prisma } from "@/lib/prisma";
import { generateJson } from "@/lib/ai";
import { findMatchingOpportunity } from "@/lib/opportunity-dedup";
import { validateExternalUrl } from "@/lib/validate-external-url";
import { updateOpportunityEmbedding } from "@/lib/vector-search";
import { notifyInstantSubscribers } from "@/lib/notification-engine";
import { invalidateCache } from "@/lib/cache";
import { processOneRawCrawlResult, type CrawlQueueBatchResult } from "@/lib/crawl-queue";

const mockedGenerateJson = generateJson as unknown as ReturnType<typeof vi.fn>;
const mockedFindMatch = findMatchingOpportunity as unknown as ReturnType<typeof vi.fn>;
const mockedValidateUrl = validateExternalUrl as unknown as ReturnType<typeof vi.fn>;
const mockedCreate = prisma.opportunity.create as unknown as ReturnType<typeof vi.fn>;
const mockedFindUnique = prisma.opportunity.findUnique as unknown as ReturnType<typeof vi.fn>;
const mockedUpdate = prisma.opportunity.update as unknown as ReturnType<typeof vi.fn>;
const mockedRawUpdate = prisma.rawCrawlResult.update as unknown as ReturnType<typeof vi.fn>;
const mockedEmbedding = updateOpportunityEmbedding as unknown as ReturnType<typeof vi.fn>;
const mockedNotify = notifyInstantSubscribers as unknown as ReturnType<typeof vi.fn>;
const mockedInvalidate = invalidateCache as unknown as ReturnType<typeof vi.fn>;

type Draft = Record<string, unknown>;

function draft(overrides: Draft = {}): Draft {
  return {
    title: "Fully Funded PhD in Germany 2027",
    organization: "Example University",
    description: "A doctoral position.",
    eligibility: "Open to all.",
    howToApply: "Apply online.",
    documentsNeeded: "CV, transcript.",
    benefits: "Full funding.",
    category: "SCHOLARSHIP",
    country: "Germany",
    remote: false,
    funding: "Fully funded",
    applyUrl: "https://example.com/apply",
    tags: ["phd"],
    deadline: "2027-06-30",
    freshness: "CURRENT",
    ...overrides,
  };
}

function freshStats(): CrawlQueueBatchResult {
  return { processed: 0, itemsNew: 0, itemsUpdated: 0, itemsDuplicate: 0, itemsExpired: 0, itemsFailed: 0, itemsNeedsReview: 0, itemsAutoPublished: 0 };
}

const ITEM: {
  id: string;
  sourceUrl: string;
  sourceName: string;
  markdown: string;
  contentHash: string;
  source: { extractionHints: null };
  autoPublish?: boolean;
} = {
  id: "raw-1",
  sourceUrl: "https://example.com/listing",
  sourceName: "Example Source",
  markdown: "# Some listing content",
  contentHash: "hash-abc",
  source: { extractionHints: null },
};

const CREATED_ROW = {
  id: "opp-new",
  title: "Fully Funded PhD in Germany 2027",
  organization: "Example University",
  category: "SCHOLARSHIP",
  deadline: new Date("2027-06-30"),
};

async function run(itemOverrides: Partial<typeof ITEM> = {}, stats = freshStats()) {
  await processOneRawCrawlResult({ ...ITEM, ...itemOverrides }, stats);
  return stats;
}

describe("processOneRawCrawlResult — auto-publish gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedValidateUrl.mockResolvedValue({ ok: true });
    mockedFindMatch.mockResolvedValue(null);
    mockedCreate.mockResolvedValue(CREATED_ROW);
    mockedFindUnique.mockResolvedValue(null);
    mockedUpdate.mockImplementation(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({
      id: where.id,
      title: "Fully Funded PhD in Germany 2027",
      organization: "Example University",
      category: "SCHOLARSHIP",
      deadline: new Date("2027-06-30"),
      ...data,
    }));
    mockedRawUpdate.mockResolvedValue({});
    mockedEmbedding.mockResolvedValue(undefined);
    mockedNotify.mockResolvedValue(undefined);
    mockedInvalidate.mockResolvedValue(undefined);
  });

  function setDrafts(...drafts: Draft[]) {
    mockedGenerateJson.mockResolvedValue({ items: drafts });
  }

  it("publishes directly when EVERY gate condition passes (trusted source + CURRENT + valid applyUrl + future deadline + dedup clean)", async () => {
    setDrafts(draft());
    const stats = await run({ autoPublish: true });

    expect(mockedCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PUBLISHED", applyUrl: "https://example.com/apply" }) })
    );
    expect(stats.itemsNew).toBe(1);
    expect(stats.itemsAutoPublished).toBe(1);
    // side effects: embedding + instant notify + featured/trending cache invalidation
    expect(mockedEmbedding).toHaveBeenCalledWith("opp-new");
    expect(mockedNotify).toHaveBeenCalledWith(expect.objectContaining({ id: "opp-new", title: expect.any(String), organization: expect.any(String) }));
    expect(mockedInvalidate).toHaveBeenCalled();
    expect(mockedRawUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ outcome: "NEW", processed: true }) }));
  });

  it("lands in AI_DRAFT when the source is NOT trusted (ad-hoc crawls never auto-publish)", async () => {
    setDrafts(draft());
    const stats = await run({ autoPublish: undefined });

    expect(mockedCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "AI_DRAFT" }) }));
    expect(stats.itemsAutoPublished).toBe(0);
    expect(mockedNotify).not.toHaveBeenCalled();
    expect(mockedEmbedding).not.toHaveBeenCalled();
  });

  it("blocks auto-publish when freshness is UNCLEAR (still counts toward needs-review)", async () => {
    setDrafts(draft({ freshness: "UNCLEAR" }));
    const stats = await run({ autoPublish: true });

    expect(mockedCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "AI_DRAFT", freshnessFlag: "UNCLEAR" }) }));
    expect(stats.itemsAutoPublished).toBe(0);
    expect(stats.itemsNeedsReview).toBe(1);
    expect(mockedNotify).not.toHaveBeenCalled();
  });

  it("blocks auto-publish when the AI found no applyUrl (EXTERNAL publish guard)", async () => {
    setDrafts(draft({ applyUrl: "" }));
    const stats = await run({ autoPublish: true });

    expect(mockedCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "AI_DRAFT", applyUrl: null }) }));
    expect(stats.itemsAutoPublished).toBe(0);
  });

  it("blocks auto-publish when applyUrl fails the SSRF validation", async () => {
    mockedValidateUrl.mockResolvedValue({ ok: false, reason: "Private network" });
    setDrafts(draft({ applyUrl: "http://127.0.0.1/admin" }));
    const stats = await run({ autoPublish: true });

    expect(mockedCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "AI_DRAFT", applyUrl: null }) }));
    expect(stats.itemsAutoPublished).toBe(0);
    expect(mockedNotify).not.toHaveBeenCalled();
  });

  it("blocks auto-publish when the deadline is already in the past", async () => {
    setDrafts(draft({ deadline: "2020-01-01" }));
    const stats = await run({ autoPublish: true });

    expect(mockedCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "AI_DRAFT" }) }));
    expect(stats.itemsAutoPublished).toBe(0);
  });

  it("promotes an existing AI_DRAFT to PUBLISHED on re-crawl when the gate passes", async () => {
    setDrafts(draft({ description: "A brand new description." }));
    mockedFindMatch.mockResolvedValue({ opportunityId: "opp-existing" });
    mockedFindUnique.mockResolvedValue({
      status: "AI_DRAFT",
      deadline: new Date("2027-06-30"),
      eligibility: "Open to all.",
      benefits: "Full funding.",
      description: "An old description.",
      documentsNeeded: "CV, transcript.",
      applyUrl: "https://example.com/apply",
      sourceContentHash: "different-hash",
    });

    const stats = await run({ autoPublish: true });

    expect(mockedUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "opp-existing" }, data: expect.objectContaining({ description: "A brand new description." }) })
    );
    expect(mockedUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "opp-existing" }, data: { status: "PUBLISHED" } })
    );
    expect(stats.itemsUpdated).toBe(1);
    expect(stats.itemsAutoPublished).toBe(1);
    expect(mockedNotify).toHaveBeenCalledWith(expect.objectContaining({ id: "opp-existing" }));
  });

  it("NEVER re-promotes a REJECTED listing, even from a trusted source with a clean gate", async () => {
    setDrafts(draft({ description: "A brand new description." }));
    mockedFindMatch.mockResolvedValue({ opportunityId: "opp-rejected" });
    mockedFindUnique.mockResolvedValue({
      status: "REJECTED",
      deadline: new Date("2027-06-30"),
      eligibility: "Open to all.",
      benefits: "Full funding.",
      description: "An old description.",
      documentsNeeded: "CV, transcript.",
      applyUrl: "https://example.com/apply",
      sourceContentHash: "different-hash",
    });

    const stats = await run({ autoPublish: true });

    // in-place field update happens (content kept fresh) but status never flips
    expect(mockedUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "opp-rejected" }, data: expect.objectContaining({ description: "A brand new description." }) })
    );
    expect(mockedUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ data: { status: "PUBLISHED" } }));
    expect(stats.itemsAutoPublished).toBe(0);
    expect(mockedNotify).not.toHaveBeenCalled();
  });

  it("writes an OpportunityChange instead of touching a PUBLISHED listing (no silent live edits, no auto-publish)", async () => {
    setDrafts(draft({ description: "A brand new description." }));
    mockedFindMatch.mockResolvedValue({ opportunityId: "opp-live" });
    mockedFindUnique.mockResolvedValue({
      status: "PUBLISHED",
      deadline: new Date("2027-06-30"),
      eligibility: "Open to all.",
      benefits: "Full funding.",
      description: "An old description.",
      documentsNeeded: "CV, transcript.",
      applyUrl: "https://example.com/apply",
      sourceContentHash: "different-hash",
    });

    const stats = await run({ autoPublish: true });

    expect(prisma.opportunityChange.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [expect.objectContaining({ opportunityId: "opp-live", field: "description" })] })
    );
    expect(mockedUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ hasPendingSourceChanges: true }) })
    );
    expect(mockedUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ data: { status: "PUBLISHED" } }));
    expect(stats.itemsAutoPublished).toBe(0);
    expect(mockedNotify).not.toHaveBeenCalled();
  });

  it("does not auto-publish a draft whose tracked fields are unchanged (duplicate path)", async () => {
    setDrafts(draft()); // same description/etc. as existing → diff is empty
    mockedFindMatch.mockResolvedValue({ opportunityId: "opp-same" });
    mockedFindUnique.mockResolvedValue({
      status: "AI_DRAFT",
      deadline: new Date("2027-06-30"),
      eligibility: "Open to all.",
      benefits: "Full funding.",
      description: "A doctoral position.",
      documentsNeeded: "CV, transcript.",
      applyUrl: "https://example.com/apply",
      sourceContentHash: "hash-abc", // identical hash → fast duplicate
    });

    const stats = await run({ autoPublish: true });

    expect(mockedUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "opp-same" }, data: { lastCheckedAt: expect.any(Date) } })
    );
    expect(mockedUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ data: { status: "PUBLISHED" } }));
    expect(stats.itemsDuplicate).toBe(1);
    expect(stats.itemsAutoPublished).toBe(0);
  });
});
