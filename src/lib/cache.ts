import { redisGet, redisSetEx, redisDel, isRedisConfigured } from "@/lib/redis";

/**
 * Cache-aside: check Redis first, fall back to computing fresh (and
 * repopulating the cache) on a miss or if Redis isn't configured at all.
 * This is the ONE function every cached route should call — never read
 * Redis directly, so the fallback behavior stays consistent everywhere.
 */
export async function getOrSetCache<T>(key: string, ttlSeconds: number, compute: () => Promise<T>): Promise<T> {
  if (isRedisConfigured()) {
    const cached = await redisGet<T>(key);
    if (cached !== null) return cached;
  }

  const fresh = await compute();

  if (isRedisConfigured()) {
    redisSetEx(key, ttlSeconds, fresh).catch((err) => console.error("Cache write failed:", err)); // fire-and-forget — never let a cache-write failure slow down or break the response
  }

  return fresh;
}

export async function invalidateCache(...keys: string[]): Promise<void> {
  if (!isRedisConfigured()) return;
  await redisDel(...keys);
}

/** Central place for every cache key + its TTL — one file to check what's cached and for how long. */
export const CACHE_KEYS = {
  HOMEPAGE_STATS: "cache:homepage:stats", // opportunities/countries/etc counters shown on the homepage
  FEATURED_OPPORTUNITIES: "cache:opportunities:featured",
  TRENDING_OPPORTUNITIES: "cache:opportunities:trending",
  CATEGORIES_LIST: "cache:categories:list",
  COUNTRIES_LIST: "cache:countries:list",
  OPPORTUNITIES_BROWSE: "cache:opportunities:browse", // prefix — caller appends a filter/page-specific suffix, see src/app/app/opportunities/page.tsx
} as const;

export const CACHE_TTL = {
  HOMEPAGE_STATS: 300, // 5 min — counters change slowly, and being 5 minutes stale on a homepage stat is invisible to users
  FEATURED_OPPORTUNITIES: 300, // 5 min — same reasoning, and this is your single most-hit query
  TRENDING_OPPORTUNITIES: 600, // 10 min — trending is inherently a slower-moving signal than "featured"
  CATEGORIES_LIST: 3600, // 1 hour — categories are effectively static, defined in code, not user data
  COUNTRIES_LIST: 3600, // 1 hour — same reasoning as categories
  OPPORTUNITIES_BROWSE: 60, // 1 min — the main browse/search page; short because filters/search change what's "correct" per-key, but still cuts repeat-query load
} as const;
