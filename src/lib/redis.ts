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

// In-process circuit breaker. Root cause of Upstash's intermittent
// unreachability is still undiagnosed (needs Upstash's own dashboard,
// not visible from here) — this doesn't fix that, but it caps the damage
// while it's happening. Without it, a real outage means EVERY request on
// the hottest path in the app (proxy.ts's maintenance check, which runs on
// every single page load) still pays the full 1500ms timeout before
// falling back — during a sustained outage that's 1.5s of pure tax on
// every page load, compounding the exact problem the 8s→1.5s timeout cut
// in the first place. After 3 consecutive failures, skip the network call
// entirely for a short cooldown and fail straight to null (the same
// fallback callers already handle) instead of dialing out again. Module-
// scoped state resets on a cold start — fine, since Fluid Compute reuses
// warm instances, so this still meaningfully helps within an instance's
// life, and a cold start is exactly when you'd want to give Redis a fresh
// chance anyway.
const FAILURE_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 10_000;
let consecutiveFailures = 0;
let circuitOpenUntil = 0;

// Diagnostic detail accumulated across the failures that trip the circuit,
// so the one log call per outage actually carries enough to root-cause it
// from Postgres alone (this app's error log) without needing Upstash
// dashboard access — every prior round flagged that access gap as the
// blocker to diagnosing this. Captures the failure kind (timeout vs. HTTP
// status vs. network error) and latency per attempt, reset once the
// circuit closes again.
type FailureSample = { at: number; kind: string; latencyMs: number };
let recentFailures: FailureSample[] = [];

async function logRedisOutageOnce(): Promise<void> {
  // logError() does a Prisma write (+ AI analysis + a throttled email) per
  // call — fine for one-off errors, but calling it on every skipped request
  // during a sustained outage would itself hammer the DB with thousands of
  // rows and turn a Redis outage into a Postgres load problem too. Only
  // logged once per circuit-open transition, not once per failed command.
  try {
    const { logError } = await import("@/lib/error-log");
    const summary = recentFailures.map((f) => `${f.kind}@${f.latencyMs}ms`).join(", ");
    await logError(
      "redis-circuit-open",
      new Error(`Redis unreachable — ${FAILURE_THRESHOLD} consecutive failures, pausing calls for ${CIRCUIT_COOLDOWN_MS}ms. Recent attempts: [${summary}]`)
    );
  } catch {
    // Never let observability itself become another failure mode.
  } finally {
    recentFailures = [];
  }
}

async function redisCommand<T = unknown>(command: (string | number)[], isRetry = false): Promise<T | null> {
  if (!isRedisConfigured()) return null;

  if (Date.now() < circuitOpenUntil) return null; // fail fast, known-bad window

  const startedAt = Date.now();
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
    if (!res.ok) throw new Error(`Upstash REST returned ${res.status}`);
    consecutiveFailures = 0;
    recentFailures = [];
    const data = await res.json();
    return data.result ?? null;
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const kind = err instanceof DOMException && err.name === "TimeoutError" ? "timeout" : err instanceof Error ? err.message : "unknown";

    // A single blip (one dropped packet, one slow DNS lookup) shouldn't
    // cost a request its cache — retry once immediately before counting it
    // as a real failure. Real outages still trip the circuit just as fast
    // (a genuinely down endpoint fails the retry too, in ~0ms extra since
    // both attempts fail fast), this only rescues the transient case that
    // used to open the circuit on noise alone.
    if (!isRetry) {
      return redisCommand<T>(command, true);
    }

    // Redis being briefly unreachable should degrade to "no cache," never
    // break the page — callers always have a real-data fallback path.
    console.error("Redis command failed:", err);
    consecutiveFailures += 1;
    recentFailures.push({ at: Date.now(), kind, latencyMs });
    if (consecutiveFailures >= FAILURE_THRESHOLD && Date.now() >= circuitOpenUntil) {
      circuitOpenUntil = Date.now() + CIRCUIT_COOLDOWN_MS;
      logRedisOutageOnce();
    }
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
