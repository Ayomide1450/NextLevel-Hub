import { prisma } from "@/lib/prisma";
import { generateJson } from "@/lib/ai";
import { logError } from "@/lib/error-log";
import { validateExternalUrl } from "@/lib/validate-external-url";
import { hashContent } from "@/lib/content-hash";
import { findMatchingOpportunity } from "@/lib/opportunity-dedup";
import { diffOpportunityFields } from "@/lib/opportunity-change-diff";
import { updateOpportunityEmbedding } from "@/lib/vector-search";
import { notifyInstantSubscribers } from "@/lib/notification-engine";
import { invalidateCache, CACHE_KEYS } from "@/lib/cache";
import {
  OPPORTUNITY_CATEGORIES,
  isDraftComplete,
  resolveCategory,
  normalizeTags,
  resolveFreshness,
  resolveDeadline,
  type ExtractedDraft,
} from "@/lib/opportunity-import";

const CATEGORIES = OPPORTUNITY_CATEGORIES;

// Extraction prompt for turning a crawled/fetched page's raw markdown into
// reviewable AI_DRAFT opportunities (or applying a detected change to an
// existing one) — shared by the ad-hoc single-URL crawl
// (src/lib/adhoc-crawl.ts) and the scheduled source crawl
// (src/lib/scheduled-crawl.ts). The original Crawl4AI/GitHub-Actions
// pipeline (scripts/crawl.py) was removed because GitHub Actions minutes
// were exhausted often enough that the scheduled job silently stopped
// running for over a week without anyone noticing (see handoff.md); the
// replacement lives inside the app's own cron and needs no Python at all.
// Extraction requirements — never invent a fact
// not present in the source —
// are enforced by this prompt AND by the required-field filter, a
// deadline/URL parser that only ever accepts well-formed values, and a
// freshness classifier that defaults to "send to review" rather than
// "assume current" whenever the model itself isn't sure.
const SYSTEM_PROMPT = `You extract and REWRITE candidate opportunity listings from real crawled page content for a
human reviewer to verify before anything goes live. Base every field ONLY on what's actually in the content
provided — never fill gaps with your own general knowledge, and never invent a deadline, funding amount,
eligibility rule, benefit, document, or application URL not present in the source text. If the content doesn't
contain enough real information to form a listing, return an empty items array rather than guessing.

Do NOT copy the source's sentences verbatim. Rewrite every field in clear, natural, original wording that
preserves the source's facts and meaning — restructure long paragraphs into short bullet points ("- " prefix)
for eligibility, benefits, documentsNeeded, and howToApply. This is a rewrite/restructure task, not a copy task.

AUDIENCE: This platform serves a global audience but is anchored in Nigeria first. Favor listings genuinely open
to Nigerian applicants. If eligibility clearly excludes Nigeria (e.g. "EU citizens only"), skip that item.

FRESHNESS: set "freshness" to "EXPIRED" if the content clearly indicates this opportunity is closed, expired, or
from a past cycle that has ended — do not include it just because it reads well. Set "freshness" to "CURRENT" only
when you're confident it's still open. If you genuinely cannot tell whether it's still open, set "freshness" to
"UNCLEAR" rather than guessing either way — an unclear listing still gets returned (for a human to decide), it is
never silently dropped or silently assumed open.

deadline: an ISO date (YYYY-MM-DD) if the source states one, or an empty string if it doesn't ("rolling deadline",
"open until filled", or simply not stated) — never invent a date.

applyUrl: find the actual application/apply-now link in the source content if one is present (an absolute URL).
If no real application URL is present in the content, leave applyUrl as an empty string — never invent or guess one.

tags: 3-6 short lowercase keywords describing this opportunity (e.g. "postgraduate", "fully-funded", "africa").

EVERY FIELD BELOW IS MANDATORY when the source actually contains that information — eligibility, howToApply,
documentsNeeded, and benefits should be filled with real specifics from the source. Leave a field blank only if
the source genuinely doesn't cover it.

Return ONLY a JSON object of this shape:
{ "items": [ {
  "title": string, "organization": string,
  "description": string (3-5 sentences in your own words: what this is, its purpose, why it matters),
  "eligibility": string, "howToApply": string, "documentsNeeded": string, "benefits": string,
  "category": one of ${CATEGORIES.join("|")}, "country": string or null, "remote": boolean, "funding": string or null,
  "applyUrl": string, "tags": string[], "deadline": string, "freshness": "CURRENT" | "EXPIRED" | "UNCLEAR"
}, ... ] }
A page that isn't actually about a real opportunity (e.g. a homepage, a contact page) should yield an empty array.`;

type Draft = ExtractedDraft;

export type CrawlQueueBatchResult = {
  processed: number;
  itemsNew: number;
  itemsUpdated: number;
  itemsDuplicate: number;
  itemsExpired: number;
  itemsFailed: number;
  itemsNeedsReview: number;
  // Subset of itemsNew/itemsUpdated that cleared the auto-publish gate
  // (trusted source + freshness CURRENT + deadline not past + applyUrl
  // validated + dedup clean) and went straight to PUBLISHED instead of
  // landing in the AI_DRAFT review queue. Ad-hoc manual crawls always
  // contribute 0 here — they never pass autoPublish.
  itemsAutoPublished: number;
};

type QueueItem = {
  id: string;
  sourceUrl: string;
  sourceName: string;
  markdown: string;
  contentHash: string | null;
  source?: { extractionHints: string | null } | null;
  // The source's trust flag (OpportunitySource.autoPublish) — true only for
  // the scheduled crawl of an opted-in source. Undefined/false (the ad-hoc
  // path) means "always land in the review queue".
  autoPublish?: boolean;
};

/**
 * Everything that must happen alongside an auto-publish, mirroring what
 * POST /api/admin/opportunities does on manual create and what the review
 * route does on manual publish: search embedding + INSTANT subscriber
 * notification. Fire-and-forget by design — a slow embedding or a failed
 * email must never fail the crawl that produced the listing.
 *
 * The notify call here is also a bug fix for the manual path: the review
 * route (publish from AI_DRAFT) historically never notified anyone, so
 * INSTANT subscribers silently missed every imported opportunity. That
 * route now calls notifyInstantSubscribers too.
 */
function publishSideEffects(
  opportunityId: string,
  opportunity: { title: string; organization: string; category: string; deadline: Date | null }
): void {
  updateOpportunityEmbedding(opportunityId).catch(() => {});
  notifyInstantSubscribers({ id: opportunityId, ...opportunity }).catch((err) =>
    console.error("Instant subscriber notification failed:", err)
  );
  // Featured/trending read from the DB on a timer — without this a fresh
  // auto-published listing wouldn't show on the homepage until TTL expiry.
  invalidateCache(CACHE_KEYS.FEATURED_OPPORTUNITIES, CACHE_KEYS.TRENDING_OPPORTUNITIES).catch(() => {});
}

/**
 * Extracts + imports a single already-stored RawCrawlResult row — the shared
 * extraction/dedup/change-detection logic behind the ad-hoc single-URL crawl
 * (src/lib/adhoc-crawl.ts) and the scheduled source crawl
 * (src/lib/scheduled-crawl.ts). Mutates `stats` in place.
 */
export async function processOneRawCrawlResult(item: QueueItem, stats: CrawlQueueBatchResult): Promise<void> {
  // Models don't reliably know today's real-world date on their own (their
  // internal sense of "now" skews toward their training cutoff) — telling it
  // explicitly is what makes "is this still open" reasoning about crawled
  // content actually correct, instead of silently defaulting to whatever the
  // model's training data considered current.
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });

  stats.processed++;
  let outcome: string = "FAILED";

  try {
      const hints = item.source?.extractionHints ? `\n\nExtraction hints for this source: ${item.source.extractionHints}` : "";
      const result = await generateJson<{ items: Draft[] }>([
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Today's real date is ${today}. Source: ${item.sourceName} (${item.sourceUrl})${hints}\n\nContent:\n${item.markdown.slice(0, 12000)}` },
      ]);
      const drafts = (Array.isArray(result?.items) ? result.items : []).filter(isDraftComplete);
      const contentHash = item.contentHash || hashContent(item.markdown);

      if (drafts.length === 0) {
        // Either genuinely not an opportunity page, or everything on it
        // read as expired — either way there's nothing to import.
        outcome = "NO_CONTENT";
      }

      let matchedOpportunityId: string | null = null;

      for (const d of drafts) {
        const freshness = resolveFreshness(d.freshness);
        if (freshness === "UNCLEAR") stats.itemsNeedsReview++;

        if (freshness === "EXPIRED") {
          outcome = outcome === "FAILED" || outcome === "NO_CONTENT" ? "EXPIRED" : outcome;
          stats.itemsExpired++;
          continue;
        }

        // Never store an AI-guessed or unsafe applyUrl — if the model
        // returned nothing (no real application link found in the source)
        // or an invalid/private-network URL, leave it blank for the admin
        // to fill in during review rather than publishing a bad link.
        let applyUrl: string | null = null;
        if (d.applyUrl) {
          const check = await validateExternalUrl(d.applyUrl);
          if (check.ok) applyUrl = d.applyUrl;
        }

        const tags = normalizeTags(d.tags);
        const deadline = resolveDeadline(d.deadline);
        const freshnessFlag = freshness === "UNCLEAR" ? "UNCLEAR" : null;

        const match = await findMatchingOpportunity({ title: d.title, organization: d.organization, sourceUrl: item.sourceUrl, applyUrl });

        // The auto-publish gate: trusted source AND every safety check the
        // manual review path would apply. Anything at all that doesn't
        // clear every condition falls back to AI_DRAFT as before — the
        // gate only ever accelerates, never skips review for a
        // questionable listing. Dedup-clean is implicit here: this branch
        // only runs when findMatchingOpportunity found no existing row.
        const canAutoPublish =
          item.autoPublish === true &&
          freshness === "CURRENT" &&
          applyUrl !== null && // EXTERNAL publish guard — no verified apply link, no publish
          (deadline === null || deadline.getTime() >= Date.now());

        if (!match) {
          const created = await prisma.opportunity.create({
            data: {
              title: d.title,
              organization: d.organization,
              description: d.description,
              eligibility: d.eligibility,
              howToApply: d.howToApply,
              documentsNeeded: d.documentsNeeded,
              benefits: d.benefits,
              category: resolveCategory(d.category),
              destinationCountry: d.country,
              remote: Boolean(d.remote),
              funding: d.funding,
              deadline,
              applicationMethod: "EXTERNAL",
              applyUrl,
              tags,
              status: canAutoPublish ? "PUBLISHED" : "AI_DRAFT",
              sourceUrl: item.sourceUrl,
              sourceName: item.sourceName,
              importedAt: new Date(),
              lastCheckedAt: new Date(),
              rawCrawlResultId: item.id,
              sourceContentHash: contentHash,
              freshnessFlag,
            },
          });
          matchedOpportunityId = created.id;
          outcome = "NEW";
          stats.itemsNew++;
          if (canAutoPublish) {
            stats.itemsAutoPublished++;
            publishSideEffects(created.id, { title: created.title, organization: created.organization, category: created.category, deadline: created.deadline });
          }
          continue;
        }

        matchedOpportunityId = match.opportunityId;
        const existing = await prisma.opportunity.findUnique({
          where: { id: match.opportunityId },
          select: { status: true, deadline: true, eligibility: true, benefits: true, description: true, documentsNeeded: true, applyUrl: true, sourceContentHash: true },
        });
        if (!existing) continue; // matched id vanished between the query and here — nothing to do

        if (existing.sourceContentHash && existing.sourceContentHash === contentHash) {
          // Exact same content as last time we checked this page — nothing changed.
          await prisma.opportunity.update({ where: { id: match.opportunityId }, data: { lastCheckedAt: new Date() } });
          outcome = outcome === "FAILED" || outcome === "NO_CONTENT" ? "DUPLICATE" : outcome;
          stats.itemsDuplicate++;
          continue;
        }

        const changes = diffOpportunityFields(
          {
            deadline: existing.deadline ? existing.deadline.toISOString() : null,
            eligibility: existing.eligibility,
            benefits: existing.benefits,
            description: existing.description,
            documentsNeeded: existing.documentsNeeded,
            applyUrl: existing.applyUrl,
          },
          {
            deadline: deadline ? deadline.toISOString() : null,
            eligibility: d.eligibility,
            benefits: d.benefits,
            description: d.description,
            documentsNeeded: d.documentsNeeded,
            applyUrl,
          }
        );

        if (changes.length === 0) {
          // Hash differs (e.g. a title tweak or whitespace change on the
          // source page) but nothing we actually track changed.
          await prisma.opportunity.update({ where: { id: match.opportunityId }, data: { lastCheckedAt: new Date(), sourceContentHash: contentHash } });
          outcome = outcome === "FAILED" || outcome === "NO_CONTENT" ? "DUPLICATE" : outcome;
          stats.itemsDuplicate++;
          continue;
        }

        if (existing.status === "PUBLISHED") {
          // Never silently change a live opportunity — log the diff and
          // flag it; an admin applies (or dismisses) it explicitly via the
          // review UI. See OpportunityChange / hasPendingSourceChanges.
          await prisma.$transaction([
            prisma.opportunityChange.createMany({
              data: changes.map((c) => ({ opportunityId: match.opportunityId, field: c.field, oldValue: c.oldValue, newValue: c.newValue, rawCrawlResultId: item.id })),
            }),
            prisma.opportunity.update({
              where: { id: match.opportunityId },
              data: { lastCheckedAt: new Date(), sourceContentHash: contentHash, hasPendingSourceChanges: true, freshnessFlag },
            }),
          ]);
        } else {
          // Not live yet (still AI_DRAFT/PENDING/REJECTED) — safe to update in place, nothing public to protect.
          const updated = await prisma.opportunity.update({
            where: { id: match.opportunityId },
            data: {
              title: d.title,
              organization: d.organization,
              description: d.description,
              eligibility: d.eligibility,
              howToApply: d.howToApply,
              documentsNeeded: d.documentsNeeded,
              benefits: d.benefits,
              category: resolveCategory(d.category),
              destinationCountry: d.country,
              remote: Boolean(d.remote),
              funding: d.funding,
              deadline,
              applyUrl,
              tags,
              lastCheckedAt: new Date(),
              sourceContentHash: contentHash,
              freshnessFlag,
            },
          });
          // Promote a still-awaiting-review draft when the source is
          // trusted and the gate passes — otherwise a trusted source's
          // first listing would publish, but every later addition would
          // pile up in AI_DRAFT forever with no one around to clear them.
          // REJECTED is deliberately excluded: an admin already said no,
          // and no automated re-crawl may override that.
          if (canAutoPublish && (existing.status === "AI_DRAFT" || existing.status === "PENDING")) {
            const published = await prisma.opportunity.update({
              where: { id: match.opportunityId },
              data: { status: "PUBLISHED" },
            });
            stats.itemsAutoPublished++;
            publishSideEffects(published.id, { title: published.title, organization: published.organization, category: published.category, deadline: published.deadline });
          }
        }
        outcome = "UPDATED";
        stats.itemsUpdated++;
      }

      await prisma.rawCrawlResult.update({ where: { id: item.id }, data: { processed: true, outcome, contentHash, matchedOpportunityId } });
    } catch (err) {
      console.error(`Crawl-queue processing failed for ${item.sourceName}:`, err);
      logError("crawl-queue:processOneRawCrawlResult", err);
      stats.itemsFailed++;
      // One bad item shouldn't stop the whole batch — mark it processed
      // anyway so it doesn't get retried forever, and move on.
      await prisma.rawCrawlResult.update({ where: { id: item.id }, data: { processed: true, outcome: "FAILED" } }).catch(() => {});
    }
}
