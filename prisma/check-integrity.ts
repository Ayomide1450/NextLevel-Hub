/**
 * Referential-integrity auditor for NextLevel Hub.
 *
 * Prisma's schema-level `@relation` only guarantees integrity for writes that
 * go *through* Prisma with the constraint active. It does NOT retroactively
 * fix rows that were inserted before a relation existed, inserted via a raw
 * SQL client, inserted via Prisma Studio with a hand-typed id, or left behind
 * by a session cookie referencing a user that no longer exists (very likely
 * candidate here — see explanation in chat).
 *
 * Usage:
 *   npx tsx prisma/check-integrity.ts            # report only, changes nothing
 *   npx tsx prisma/check-integrity.ts --fix       # also deletes orphaned rows
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const FIX = process.argv.includes("--fix");

type Check = {
  label: string;
  findOrphans: () => Promise<{ id: string }[]>;
  deleteOrphans: (ids: string[]) => Promise<unknown>;
};

async function run() {
  const userIds = new Set((await prisma.user.findMany({ select: { id: true } })).map((u) => u.id));
  const opportunityIds = new Set(
    (await prisma.opportunity.findMany({ select: { id: true } })).map((o) => o.id)
  );

  const checks: Check[] = [
    {
      label: "Account.userId -> User.id",
      findOrphans: async () =>
        (await prisma.account.findMany({ select: { id: true, userId: true } })).filter(
          (r) => !userIds.has(r.userId)
        ),
      deleteOrphans: (ids) => prisma.account.deleteMany({ where: { id: { in: ids } } }),
    },
    {
      label: "Session.userId -> User.id",
      findOrphans: async () =>
        (await prisma.session.findMany({ select: { id: true, userId: true } })).filter(
          (r) => !userIds.has(r.userId)
        ),
      deleteOrphans: (ids) => prisma.session.deleteMany({ where: { id: { in: ids } } }),
    },
    {
      label: "Profile.userId -> User.id",
      findOrphans: async () =>
        (await prisma.profile.findMany({ select: { id: true, userId: true } })).filter(
          (r) => !userIds.has(r.userId)
        ),
      deleteOrphans: (ids) => prisma.profile.deleteMany({ where: { id: { in: ids } } }),
    },
    {
      label: "Application.userId -> User.id",
      findOrphans: async () =>
        (await prisma.application.findMany({ select: { id: true, userId: true } })).filter(
          (r) => !userIds.has(r.userId)
        ),
      deleteOrphans: (ids) => prisma.application.deleteMany({ where: { id: { in: ids } } }),
    },
    {
      label: "Application.opportunityId -> Opportunity.id",
      findOrphans: async () =>
        (await prisma.application.findMany({ select: { id: true, opportunityId: true } })).filter(
          (r) => !opportunityIds.has(r.opportunityId)
        ),
      deleteOrphans: (ids) => prisma.application.deleteMany({ where: { id: { in: ids } } }),
    },
    {
      label: "SavedOpportunity.userId -> User.id",
      findOrphans: async () =>
        (await prisma.savedOpportunity.findMany({ select: { id: true, userId: true } })).filter(
          (r) => !userIds.has(r.userId)
        ),
      deleteOrphans: (ids) => prisma.savedOpportunity.deleteMany({ where: { id: { in: ids } } }),
    },
    {
      label: "SavedOpportunity.opportunityId -> Opportunity.id",
      findOrphans: async () =>
        (await prisma.savedOpportunity.findMany({ select: { id: true, opportunityId: true } })).filter(
          (r) => !opportunityIds.has(r.opportunityId)
        ),
      deleteOrphans: (ids) => prisma.savedOpportunity.deleteMany({ where: { id: { in: ids } } }),
    },
    {
      label: "Resume.userId -> User.id",
      findOrphans: async () =>
        (await prisma.resume.findMany({ select: { id: true, userId: true } })).filter(
          (r) => !userIds.has(r.userId)
        ),
      deleteOrphans: (ids) => prisma.resume.deleteMany({ where: { id: { in: ids } } }),
    },
    {
      label: "CoverLetter.userId -> User.id",
      findOrphans: async () =>
        (await prisma.coverLetter.findMany({ select: { id: true, userId: true } })).filter(
          (r) => !userIds.has(r.userId)
        ),
      deleteOrphans: (ids) => prisma.coverLetter.deleteMany({ where: { id: { in: ids } } }),
    },
    {
      label: "CoverLetter.opportunityId -> Opportunity.id (nullable, only checked when set)",
      findOrphans: async () =>
        (await prisma.coverLetter.findMany({ select: { id: true, opportunityId: true } })).filter(
          (r) => r.opportunityId !== null && !opportunityIds.has(r.opportunityId)
        ),
      deleteOrphans: (ids) =>
        // Opportunity is optional on CoverLetter, so heal instead of deleting the letter itself.
        prisma.coverLetter.updateMany({ where: { id: { in: ids } }, data: { opportunityId: null } }),
    },
    {
      label: "AiChat.userId -> User.id",
      findOrphans: async () =>
        (await prisma.aiChat.findMany({ select: { id: true, userId: true } })).filter(
          (r) => !userIds.has(r.userId)
        ),
      deleteOrphans: (ids) => prisma.aiChat.deleteMany({ where: { id: { in: ids } } }),
    },
    {
      label: "Notification.userId -> User.id",
      findOrphans: async () =>
        (await prisma.notification.findMany({ select: { id: true, userId: true } })).filter(
          (r) => !userIds.has(r.userId)
        ),
      deleteOrphans: (ids) => prisma.notification.deleteMany({ where: { id: { in: ids } } }),
    },
  ];

  let totalOrphans = 0;
  for (const check of checks) {
    const orphans = await check.findOrphans();
    if (orphans.length === 0) {
      console.log(`OK    ${check.label}`);
      continue;
    }
    totalOrphans += orphans.length;
    console.log(`FOUND ${orphans.length} orphan(s) — ${check.label}`);
    console.log(`      ids: ${orphans.map((o) => o.id).join(", ")}`);
    if (FIX) {
      await check.deleteOrphans(orphans.map((o) => o.id));
      console.log(`      -> cleaned up`);
    }
  }

  console.log("");
  if (totalOrphans === 0) {
    console.log("No referential-integrity issues found.");
  } else if (!FIX) {
    console.log(`${totalOrphans} orphaned row(s) found. Re-run with --fix to remove them.`);
  } else {
    console.log(`${totalOrphans} orphaned row(s) cleaned up.`);
  }
}

run()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
