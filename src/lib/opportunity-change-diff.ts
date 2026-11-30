// Pure diffing between an opportunity's current fields and a freshly
// re-crawled draft of the same listing — used by processOneRawCrawlResult
// (src/lib/crawl-queue.ts) to build the OpportunityChange rows the admin
// reviews. Kept dependency-free (no Prisma import) so it's cheap to unit
// test, same reasoning as opportunity-import.ts.

export const TRACKED_CHANGE_FIELDS = ["deadline", "eligibility", "benefits", "description", "documentsNeeded", "applyUrl"] as const;
export type TrackedChangeField = (typeof TRACKED_CHANGE_FIELDS)[number];

export type FieldChange = { field: TrackedChangeField; oldValue: string | null; newValue: string | null };

function normalize(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/**
 * Compares only the fields worth alerting an admin about — factual/
 * decision-relevant content (deadline, eligibility, benefits, description,
 * documentsNeeded, applyUrl), not cosmetic AI-rewrite variance in fields
 * that were never diffed against a stable prior value (title, category,
 * tags). Returns only the fields that actually changed.
 */
export function diffOpportunityFields(
  current: { deadline: string | null; eligibility: string | null; benefits: string | null; description: string; documentsNeeded: string | null; applyUrl: string | null },
  incoming: { deadline: string | null; eligibility: string | null; benefits: string | null; description: string; documentsNeeded: string | null; applyUrl: string | null }
): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const field of TRACKED_CHANGE_FIELDS) {
    const oldValue = normalize(current[field]);
    const newValue = normalize(incoming[field]);
    if (oldValue !== newValue) {
      changes.push({ field, oldValue: current[field] ?? null, newValue: incoming[field] ?? null });
    }
  }
  return changes;
}
