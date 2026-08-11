import { prisma } from "@/lib/prisma";
import { VOICE_INTERVIEW_WINDOW_MS } from "@/lib/usage";

// Both RateLimitEvent and UsageEvent are pure sliding-window audit trails —
// once a row falls out of every window that ever reads it, it has no further
// purpose and can be deleted outright (this app has no hard-delete taboo for
// these two tables the way it does for user-facing content).
//
// RateLimitEvent: the longest window any checkRateLimit() call site uses
// today is the 24h digest-email quota in notification-engine.ts (everything
// else is 5-60 min). Doubled for safety margin against a future caller
// picking a slightly longer window without remembering to bump this.
const RATE_LIMIT_EVENT_MAX_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;

// UsageEvent: the longest lookback in src/lib/usage.ts is the 7-day
// VOICE_INTERVIEW window (everything else is the 24h default). Doubled for
// the same reason as above.
const USAGE_EVENT_MAX_WINDOW_MS = 2 * VOICE_INTERVIEW_WINDOW_MS;

export type PruneEventsResult = {
  rateLimitEventsDeleted: number;
  usageEventsDeleted: number;
};

/**
 * Deletes RateLimitEvent/UsageEvent rows old enough that no current
 * sliding-window check could still be reading them — keeps both tables
 * bounded instead of growing forever. Safe to call as often as desired;
 * plain `deleteMany` on an indexed `createdAt`, no side effects.
 */
export async function pruneEventTables(): Promise<PruneEventsResult> {
  const rateLimitCutoff = new Date(Date.now() - RATE_LIMIT_EVENT_MAX_WINDOW_MS);
  const usageCutoff = new Date(Date.now() - USAGE_EVENT_MAX_WINDOW_MS);

  const [rateLimitResult, usageResult] = await Promise.all([
    prisma.rateLimitEvent.deleteMany({ where: { createdAt: { lt: rateLimitCutoff } } }),
    prisma.usageEvent.deleteMany({ where: { createdAt: { lt: usageCutoff } } }),
  ]);

  return { rateLimitEventsDeleted: rateLimitResult.count, usageEventsDeleted: usageResult.count };
}
