import { prisma } from "@/lib/prisma";

/**
 * Generic sliding-window rate limiter backed by the database (works
 * correctly across Vercel's multiple concurrent serverless instances, unlike
 * an in-memory counter, which would reset per-instance and not actually
 * limit anything in production).
 *
 * Records an attempt and returns whether it should be ALLOWED. Always
 * records first, then checks — so a request that gets rate-limited still
 * counts toward the next window (prevents a limited attacker from probing
 * right at the edge of the window forever).
 */
export async function checkRateLimit(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean; retryAfterMs: number }> {
  const since = new Date(Date.now() - windowMs);

  // Sequential, not Promise.all: the count must observe this request's own
  // just-created row (and any sibling requests' rows that committed first)
  // to actually enforce the limit under concurrent bursts — running these
  // in parallel let the read start before the write committed, undercounting.
  await prisma.rateLimitEvent.create({ data: { key } });
  const recent = await prisma.rateLimitEvent.findMany({ where: { key, createdAt: { gte: since } }, orderBy: { createdAt: "asc" } });

  if (recent.length <= limit) {
    return { allowed: true, retryAfterMs: 0 };
  }

  const oldestInWindow = recent[0].createdAt;
  const retryAfterMs = oldestInWindow.getTime() + windowMs - Date.now();
  return { allowed: false, retryAfterMs: Math.max(0, retryAfterMs) };
}

/** Extracts the caller's IP the same way the rest of the app does, for use as a rate-limit key. */
export function getClientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}
