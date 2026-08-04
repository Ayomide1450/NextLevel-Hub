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
      // Was 8000ms — that figure came from working around next dev's
      // on-demand route compilation stealing the event loop (10-30s
      // compiles blocking a genuinely healthy Upstash endpoint from
      // responding in time). That reasoning doesn't hold in production:
      // every serverless/edge invocation gets its own isolated event loop,
      // so a healthy REST call to Upstash returns in well under a second
      // even cross-region. 8s meant every real Redis outage cost 8 full
      // seconds per request on the hottest paths in the app (this is on
      // proxy.ts's maintenance check, which runs on every single page
      // load) — confirmed live: 2000+ timeouts over 11 days, each one an
      // 8s stall before falling back. Still generous for a REST KV call,
      // just no longer an 8x tax on top of a real outage.
      signal: AbortSignal.timeout(1500),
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
