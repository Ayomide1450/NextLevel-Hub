/**
 * One-time migration step for the /admin/login invite gate (see that
 * page's own comment, and src/lib/admin-invite.ts). Generates one invite
 * per existing AdminUser row so nobody already using the panel gets locked
 * out by the deploy itself — without this, every current admin's browser
 * is an "unrecognized device" the moment the gate ships, and there'd be no
 * way back in except direct DB access.
 *
 * Prints each link to the console rather than emailing it — deliberately,
 * since this repo's SES migration may not have a verified sending domain
 * yet when this runs (see handoff.md), and a security-critical link like
 * this shouldn't depend on email deliverability being solid on day one.
 * Hand these to the real admins directly (Slack/Signal/in person) instead.
 *
 * Safe to re-run for an admin with no *unused* invite yet — running it
 * again after everyone's already redeemed their first invite (and
 * therefore has a trusted device) is a harmless no-op for them, since the
 * login gate accepts an already-trusted device without needing a fresh one.
 *
 * Usage:
 *   npx tsx prisma/seed-admin-invites.ts
 */
import { PrismaClient } from "@prisma/client";
import crypto from "crypto";

const prisma = new PrismaClient();
const INVITE_EXPIRY_DAYS = 30; // longer than the normal 7-day default — this is a one-time migration grace window, not routine onboarding
const APP_URL = process.env.NEXTAUTH_URL || "https://www.nextlevelhub.xyz";

async function main() {
  const admins = await prisma.adminUser.findMany({ select: { id: true, email: true, name: true } });
  if (admins.length === 0) {
    console.log("No AdminUser rows found — nothing to seed.");
    return;
  }

  for (const admin of admins) {
    const existingUnused = await prisma.adminInvite.findFirst({
      where: { email: admin.email, usedAt: null, expiresAt: { gt: new Date() } },
    });
    if (existingUnused) {
      console.log(`${admin.name} (${admin.email}) already has an unused invite — skipping: ${APP_URL}/admin/login?invite=${existingUnused.token}`);
      continue;
    }

    const token = crypto.randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + INVITE_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
    await prisma.adminInvite.create({ data: { email: admin.email, token, createdByAdminId: null, expiresAt } });
    console.log(`${admin.name} (${admin.email}): ${APP_URL}/admin/login?invite=${token}  (expires ${expiresAt.toISOString()})`);
  }

  console.log("\nDone. Send each admin their own link before the invite gate ships to production.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
