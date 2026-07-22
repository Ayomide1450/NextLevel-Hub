import { prisma } from "@/lib/prisma";
import { sendOpportunityDigestEmail } from "@/lib/email";
import { checkRateLimit } from "@/lib/rate-limit";

// Reserves 80 of Resend's 100/day free-tier cap for digest emails, leaving
// 20/day headroom for transactional mail (password resets, verifications,
// status changes) that must never be starved out by a digest run. Uses the
// same DB-backed sliding-window limiter as everything else — correct across
// Vercel's multiple concurrent instances, unlike an in-memory counter.
const DAILY_DIGEST_EMAIL_BUDGET = 80;
const QUOTA_KEY = "global-digest-emails";

async function hasQuotaRemaining(): Promise<boolean> {
  const { allowed } = await checkRateLimit(QUOTA_KEY, DAILY_DIGEST_EMAIL_BUDGET, 24 * 60 * 60 * 1000);
  return allowed;
}

/**
 * Runs the scheduled digest — call this once daily via Vercel Cron. Handles
 * both DAILY and WEEKLY subscriptions in one pass; WEEKLY ones are simply
 * skipped on days where less than 7 days have passed since their last send.
 * INSTANT subscriptions are NOT handled here — see notifyInstantSubscribers,
 * triggered at opportunity-publish time instead of on a schedule.
 */
export async function runScheduledDigests(): Promise<{ sent: number; skippedQuota: number }> {
  const subscriptions = await prisma.notificationSubscription.findMany({
    where: { enabled: true, frequency: { in: ["DAILY", "WEEKLY"] } },
    include: { user: { select: { email: true, name: true } } },
  });

  let sent = 0;
  let skippedQuota = 0;

  for (const sub of subscriptions) {
    const isDue =
      sub.frequency === "DAILY" ||
      (sub.frequency === "WEEKLY" && sub.lastSentAt < new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
    if (!isDue) continue;

    const opportunities = await prisma.opportunity.findMany({
      where: {
        status: "PUBLISHED",
        category: { in: sub.categories as never[] },
        createdAt: { gt: sub.lastSentAt },
        OR: [{ deadline: null }, { deadline: { gte: new Date() } }],
      },
      select: { id: true, title: true, organization: true, category: true, deadline: true },
      orderBy: { createdAt: "desc" },
      take: 10, // a digest should be a highlight reel, not an exhaustive dump
    });

    // Always advance the cursor, even with nothing to send — otherwise a
    // quiet week would just accumulate into one enormous digest later,
    // rather than correctly reflecting "nothing new this period."
    if (opportunities.length === 0) {
      await prisma.notificationSubscription.update({ where: { id: sub.id }, data: { lastSentAt: new Date() } });
      continue;
    }

    if (!(await hasQuotaRemaining())) {
      skippedQuota++;
      continue; // don't advance the cursor — this subscriber's digest is retried next run, not lost
    }

    await sendOpportunityDigestEmail(sub.user.email, sub.user.name || "there", opportunities, sub.frequency as "DAILY" | "WEEKLY");
    await prisma.notificationSubscription.update({ where: { id: sub.id }, data: { lastSentAt: new Date() } });
    sent++;
  }

  return { sent, skippedQuota };
}

/**
 * Called at opportunity-publish time (not on a schedule) — notifies anyone
 * subscribed to INSTANT for a matching category. Deliberately the smallest,
 * most conservative piece of this engine: a single popular opportunity could
 * otherwise fan out to many emails at once and burn the whole daily budget
 * in one event, so this checks quota per-recipient and simply stops early
 * (silently, logged) rather than partially notifying with no visibility.
 */
export async function notifyInstantSubscribers(opportunity: { id: string; title: string; organization: string; category: string; deadline: Date | null }): Promise<void> {
  const subscribers = await prisma.notificationSubscription.findMany({
    where: { enabled: true, frequency: "INSTANT", categories: { has: opportunity.category } },
    include: { user: { select: { email: true, name: true } } },
  });

  for (const sub of subscribers) {
    if (!(await hasQuotaRemaining())) {
      console.warn(`Instant notification quota exhausted — skipping remaining subscribers for opportunity ${opportunity.id}`);
      break;
    }
    sendOpportunityDigestEmail(sub.user.email, sub.user.name || "there", [opportunity], "INSTANT").catch((err) =>
      console.error("Instant notification failed:", err)
    );
  }
}
