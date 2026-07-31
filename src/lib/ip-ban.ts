import { prisma } from "@/lib/prisma";

/**
 * App-level equivalent of a fail2ban jail — Vercel is serverless (no
 * persistent host, no SSH, no auth log to tail), so real fail2ban can't run
 * here. This reproduces the same jail model with the tools that ARE
 * available on this stack: a DB-backed failure counter (mirrors fail2ban's
 * "findtime"/"maxretry") that promotes an IP into a hard, request-blocking
 * ban (mirrors "bantime") once it crosses the threshold.
 *
 * This is a separate, IP-scoped layer on top of two things that already
 * exist: checkRateLimit() (throttles, never fully cuts an IP off) and
 * per-account lockout in credentials-auth.ts (protects one account, not the
 * IP spraying many). Neither of those stops one IP from grinding through
 * many different email addresses forever.
 */
const MAX_RETRY = 6; // failures allowed within FIND_WINDOW_MS before a ban
const FIND_WINDOW_MS = 10 * 60 * 1000; // 10 min — fail2ban's "findtime"
const BAN_DURATION_MS = 60 * 60 * 1000; // 1 hour — fail2ban's "bantime"

function failureKey(scope: string, ip: string): string {
  return `auth-fail:${scope}:${ip}`;
}

/** True if this IP is currently under an active ban (any scope — a ban blocks the whole IP, not just one login form). */
export async function isIpBanned(ip: string): Promise<{ banned: boolean; retryAfterMs: number }> {
  if (ip === "unknown") return { banned: false, retryAfterMs: 0 }; // never ban the "we couldn't determine an IP" bucket — would lock out everyone behind it

  const ban = await prisma.bannedIp.findUnique({ where: { ip } });
  if (!ban || ban.expiresAt <= new Date()) return { banned: false, retryAfterMs: 0 };

  return { banned: true, retryAfterMs: ban.expiresAt.getTime() - Date.now() };
}

/**
 * Records one failed auth attempt from this IP and promotes it to a ban once
 * MAX_RETRY is crossed within FIND_WINDOW_MS. Call this ONLY on genuine
 * credential failures (wrong password, unknown account) — never on
 * legitimate flow-control branches like "2FA code required" or "new device
 * code sent", which aren't attacks.
 */
export async function recordFailedAuthAttempt(scope: string, ip: string): Promise<void> {
  if (ip === "unknown") return;

  const key = failureKey(scope, ip);
  const since = new Date(Date.now() - FIND_WINDOW_MS);

  // Sequential, not Promise.all — same reasoning as checkRateLimit() in
  // rate-limit.ts: running these in parallel lets the count start before
  // this request's own write commits, undercounting under a concurrent
  // burst and delaying the ban past MAX_RETRY.
  await prisma.rateLimitEvent.create({ data: { key } });
  const recentCount = await prisma.rateLimitEvent.count({ where: { key, createdAt: { gte: since } } });

  if (recentCount < MAX_RETRY) return;

  await prisma.bannedIp.upsert({
    where: { ip },
    create: { ip, reason: `${recentCount} failed ${scope} attempts within ${FIND_WINDOW_MS / 60000} min`, expiresAt: new Date(Date.now() + BAN_DURATION_MS) },
    update: { reason: `${recentCount} failed ${scope} attempts within ${FIND_WINDOW_MS / 60000} min`, expiresAt: new Date(Date.now() + BAN_DURATION_MS) },
  });
}
