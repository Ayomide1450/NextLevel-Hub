// Pure helpers for the crawl-queue AI extraction pipeline
// (src/lib/crawl-queue.ts's processOneRawCrawlResult, shared by the
// scheduled crawl and the ad-hoc "Crawl a URL now" button) — kept
// dependency-free (no Prisma/Next imports) so they're cheap to unit test
// directly, same reasoning as admin-roles.ts.

export const OPPORTUNITY_CATEGORIES = [
  "SCHOLARSHIP", "REMOTE_JOB", "JOB", "INTERNSHIP", "GRANT", "FELLOWSHIP", "COMPETITION", "CONFERENCE",
  "FREE_TRAINING", "PAID_TRAINING", "UNITED_NATIONS", "LEADERSHIP_PROGRAM",
] as const;

export type Freshness = "CURRENT" | "EXPIRED" | "UNCLEAR";

export type ExtractedDraft = {
  title: string;
  organization: string;
  description: string;
  eligibility: string;
  howToApply: string;
  documentsNeeded: string;
  benefits: string;
  category: string;
  country: string | null;
  remote: boolean;
  funding: string | null;
  applyUrl: string;
  tags: string[];
  deadline: string | null; // ISO date string, or null when the source doesn't state one
  freshness: Freshness;
};

/**
 * A draft only becomes a reviewable AI_DRAFT opportunity if the source
 * actually contained every field the app treats as required editorial
 * content — enforces "leave it blank/Not specified rather than guessing"
 * at the code level, not just via the AI prompt.
 */
export function isDraftComplete(d: Partial<ExtractedDraft>): d is ExtractedDraft {
  return Boolean(d.title && d.organization && d.description && d.eligibility && d.howToApply && d.documentsNeeded && d.benefits);
}

/** Falls back to SCHOLARSHIP for any category the model returns that isn't in the app's fixed enum — never lets an invalid string reach Prisma. */
export function resolveCategory(category: string | undefined): (typeof OPPORTUNITY_CATEGORIES)[number] {
  return (OPPORTUNITY_CATEGORIES as readonly string[]).includes(category ?? "")
    ? (category as (typeof OPPORTUNITY_CATEGORIES)[number])
    : "SCHOLARSHIP";
}

/** Lowercase, trimmed, de-duplicated, capped at 6 — matches the SkillsInput UI's plain-string-array shape used elsewhere on Opportunity (requiredSkills). */
export function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  for (const t of tags) {
    const clean = String(t).trim().toLowerCase();
    if (clean) seen.add(clean);
  }
  return Array.from(seen).slice(0, 6);
}

/** One of "CURRENT" | "EXPIRED" | "UNCLEAR" — anything else the model returns is treated as UNCLEAR (send to admin review) rather than assumed current. */
export function resolveFreshness(freshness: unknown): Freshness {
  return freshness === "CURRENT" || freshness === "EXPIRED" ? freshness : "UNCLEAR";
}

/** A parseable ISO date string, or null — never lets a malformed date string reach Prisma's DateTime column. */
export function resolveDeadline(deadline: unknown): Date | null {
  if (typeof deadline !== "string" || !deadline.trim()) return null;
  const parsed = new Date(deadline);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const STOPWORDS = new Set(["the", "a", "an", "and", "or", "of", "for", "to", "in", "on", "at", "by", "with"]);

/** Lowercased, punctuation-stripped, stopword-free token set — the shared normalization step behind titleSimilarity. */
export function titleTokens(title: string): Set<string> {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
  return new Set(words);
}

/**
 * Jaccard similarity (0-1) between two opportunity titles' token sets — the
 * dependency-free stand-in for a real string-distance library (this repo
 * avoids adding new npm dependencies for small, self-contained checks; see
 * simple-markdown.ts for the same reasoning). Good enough to catch "MTN
 * Foundation Scholarship 2026" vs "MTN Foundation Scholarship Program 2026"
 * as the same listing without needing semantic embeddings for every
 * comparison.
 */
export function titleSimilarity(a: string, b: string): number {
  const setA = titleTokens(a);
  const setB = titleTokens(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) if (setB.has(token)) intersection++;
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/** Above this, two opportunities from the same organization are treated as the same listing rather than two separate ones. */
export const DUPLICATE_TITLE_SIMILARITY_THRESHOLD = 0.6;
