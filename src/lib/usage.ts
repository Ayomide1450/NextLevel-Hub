import { prisma } from "@/lib/prisma";
import type { UsageType } from "@prisma/client";

// Free-plan limits per rolling window (24h by default, see WINDOWS_MS below
// for the per-type override). PREMIUM and ADMIN roles bypass these entirely
// (see checkUsageLimit below). Adjust here — this is the one place both
// numbers live. Deliberately tight (1/1/5) so free users get a real taste
// of each AI feature, then hit the upgrade prompt quickly.
export const LIMITS: Record<UsageType, number> = {
  RESUME_ANALYSIS: 1,
  COACH_MESSAGE: 5,
  COVER_LETTER: 1,
  VOICE_INTERVIEW: 1,
};

const DEFAULT_WINDOW_MS = 24 * 60 * 60 * 1000;

// A voice interview costs roughly 6-10 LLM calls plus 6-10 Whisper
// transcriptions per attempt — far more expensive than a single chat
// message or resume analysis — so it gets its own, longer rolling window
// instead of sharing the 24h default. Named constant so this is trivially
// changed without touching route/UI code.
export const VOICE_INTERVIEW_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const WINDOWS_MS: Partial<Record<UsageType, number>> = {
  VOICE_INTERVIEW: VOICE_INTERVIEW_WINDOW_MS,
};

export type UsageStatus = {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  resetsAt: Date | null; // when the oldest event in the current window falls out of it
};

/**
 * Checks whether userId can perform `type` right now, WITHOUT recording a
 * new event — use this for read-only "how many do I have left" displays
 * (e.g. the dashboard free-plan widget).
 */
export async function getUsageStatus(userId: string, type: UsageType): Promise<UsageStatus> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, premiumUntil: true } });
  const limit = LIMITS[type];

  const isPremium = user?.role === "PREMIUM" || (user?.premiumUntil != null && user.premiumUntil > new Date());
  if (isPremium) {
    return { allowed: true, used: 0, limit, remaining: limit, resetsAt: null };
  }

  const windowMs = WINDOWS_MS[type] ?? DEFAULT_WINDOW_MS;
  const since = new Date(Date.now() - windowMs);
  const used = await prisma.usageEvent.count({ where: { userId, type, createdAt: { gte: since } } });

  // Only fetch the single oldest row (not the whole window) when there's
  // actually something to compute a reset time from.
  const oldest = used > 0
    ? await prisma.usageEvent.findFirst({ where: { userId, type, createdAt: { gte: since } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } })
    : null;
  const resetsAt = oldest ? new Date(oldest.createdAt.getTime() + windowMs) : null;

  return { allowed: used < limit, used, limit, remaining: Math.max(0, limit - used), resetsAt };
}

/**
 * Records one usage event unconditionally — call this AFTER a successful AI
 * call, once you've already gated access with getUsageStatus, so a failed
 * generation doesn't cost the user one of their limited free uses.
 */
export async function recordUsage(userId: string, type: UsageType): Promise<void> {
  await prisma.usageEvent.create({ data: { userId, type } });
}

/**
 * Checks the limit AND records a new event in one call — use this when the
 * action is cheap/fast enough (or idempotent enough) that charging upfront is
 * fine, e.g. a chat message. For expensive/failure-prone calls, prefer
 * getUsageStatus() + recordUsage() separately so failures don't cost a use.
 */
export async function checkAndRecordUsage(userId: string, type: UsageType): Promise<UsageStatus> {
  const status = await getUsageStatus(userId, type);
  if (!status.allowed) return status;

  await prisma.usageEvent.create({ data: { userId, type } });
  return { ...status, used: status.used + 1, remaining: Math.max(0, status.remaining - 1) };
}
