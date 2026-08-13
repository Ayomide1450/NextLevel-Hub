/**
 * Read-only summary of unresolved production errors from ErrorLog — the
 * same table /admin/ops's dashboard reads from, just accessible from a
 * one-time workflow instead of the admin panel. For a fleet-wide "what's
 * actually broken right now" check without needing to click through the
 * admin UI. Never modifies anything.
 *
 * Usage:
 *   npx tsx prisma/summarize-errors.ts [days=7]
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const days = parseInt(process.argv[2] || "7", 10) || 7;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const unresolved = await prisma.errorLog.groupBy({
    by: ["source"],
    where: { createdAt: { gte: since }, resolved: false },
    _count: { _all: true },
    orderBy: { _count: { source: "desc" } },
  });

  if (unresolved.length === 0) {
    console.log(`No unresolved errors logged in the last ${days} day(s).`);
    return;
  }

  console.log(`Unresolved errors in the last ${days} day(s), grouped by source:`);
  for (const row of unresolved) {
    // Full message + stack, not truncated — csp-violation's source-file/
    // sample detail lives in `stack`, and client-error's digest/url live
    // deep in `message`, past what a short preview would ever reach.
    const latest = await prisma.errorLog.findFirst({
      where: { source: row.source, createdAt: { gte: since }, resolved: false },
      orderBy: { createdAt: "desc" },
      select: { message: true, stack: true, createdAt: true },
    });
    console.log(`\n  ===== [${row._count._all}x] ${row.source} =====`);
    console.log(`  latest: ${latest?.createdAt.toISOString()}`);
    console.log(`  message: ${latest?.message}`);
    if (latest?.stack) console.log(`  stack:\n${latest.stack}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
