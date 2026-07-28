import { redisGet, redisSetEx } from "@/lib/redis";

/**
 * Edge-safe half of the maintenance-mode toggle — Redis only, no Prisma
 * import at all, so this is safe for middleware.ts to import directly (same
 * reasoning as src/auth.config.ts vs src/auth.ts: middleware runs in the
 * Edge Runtime and can't bundle a real Postgres driver). src/lib/site-config.ts
 * holds the Node-only DB read/write side and calls back into this file to
 * refresh the mirror after every change.
 */

export const MAINTENANCE_REDIS_KEY = "site-config:maintenance";
// Long-lived on purpose — refreshed on every toggle and every admin settings
// page load, so it effectively never expires while the setting is actively
// managed. This is a mirror for Edge middleware, not the source of truth.
export const MAINTENANCE_REDIS_TTL_SECONDS = 24 * 60 * 60;

export type MaintenanceState = {
  enabled: boolean;
  message: string | null;
  updatedAt: string | null;
  updatedByAdminName: string | null;
};

export async function cacheMaintenanceState(state: MaintenanceState): Promise<void> {
  await redisSetEx(MAINTENANCE_REDIS_KEY, MAINTENANCE_REDIS_TTL_SECONDS, state);
}

/**
 * What middleware actually calls. Falls back to the old MAINTENANCE_MODE env
 * var if Redis isn't configured (see .env.example) or the mirror hasn't been
 * populated yet (a fresh deploy before any admin has opened the settings
 * page) — so behavior never regresses versus the previous env-var-only toggle.
 */
export async function getMaintenanceStateForMiddleware(): Promise<boolean> {
  const cached = await redisGet<MaintenanceState>(MAINTENANCE_REDIS_KEY);
  if (cached !== null) return cached.enabled;
  return process.env.MAINTENANCE_MODE === "true";
}
