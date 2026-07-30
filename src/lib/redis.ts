/**
 * Upstash Redis via their raw REST API — no @upstash/redis package
 * installed (this environment can't add new dependencies). Every command
 * is a POST with a JSON array like ["GET", "key"] or ["SETEX", "key",
 * "300", "value"], auth'd with a Bearer token. This is Upstash's own
 * documented low-level protocol, not a workaround — their official SDK is
 * a thin wrapper over exactly this.
 */
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

export function isRedisConfigured(): boolean {
  return Boolean(REDIS_URL && REDIS_TOKEN);
}

async function redisCommand<T = unknown>(command: (string | number)[]): Promise<T | null> {
  if (!isRedisConfigured()) return null;
  try {
    const res = await fetch(REDIS_URL!, {
      method: "POST",
      headers: { Authorization: `Bearer ${REDIS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(command),
      // 3000ms was too tight in practice: during next dev's on-demand route
      // compilation (routes can take 10-30s to compile on first hit, and
      // Node's event loop is largely busy doing that work), this fired
      // spuriously against a genuinely healthy Upstash endpoint — confirmed
      // by the same request succeeding in well under a second when run
      // isolated, outside a busy dev-server process. Still bounded (a slow
      // cache must never make a page slower than no cache at all), just
      // less trigger-happy during legitimate cold-start CPU contention.
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.result ?? null;
  } catch (err) {
    // Redis being briefly unreachable should degrade to "no cache," never
    // break the page — callers always have a real-data fallback path.
    console.error("Redis command failed:", err);
    return null;
  }
}

export async function redisGet<T>(key: string): Promise<T | null> {
  const raw = await redisCommand<string>(["GET", key]);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function redisSetEx(key: string, ttlSeconds: number, value: unknown): Promise<void> {
  await redisCommand(["SETEX", key, ttlSeconds, JSON.stringify(value)]);
}

export async function redisDel(...keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await redisCommand(["DEL", ...keys]);
}
