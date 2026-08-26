// Pure helpers for the crawl-queue AI extraction pipeline
// (src/app/api/admin/process-crawl-queue/route.ts) — kept dependency-free
// (no Prisma/Next imports) so they're cheap to unit test directly, same
// reasoning as admin-roles.ts.

export const OPPORTUNITY_CATEGORIES = [
  "SCHOLARSHIP", "REMOTE_JOB", "JOB", "INTERNSHIP", "GRANT", "FELLOWSHIP", "COMPETITION", "CONFERENCE",
  "FREE_TRAINING", "PAID_TRAINING", "UNITED_NATIONS", "LEADERSHIP_PROGRAM",
] as const;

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
