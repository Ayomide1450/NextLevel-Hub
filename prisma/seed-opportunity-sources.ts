/**
 * One-time import of the old scripts/sources.json into the new
 * OpportunitySource table. Safe to re-run — upserts by URL, so it never
 * creates duplicates. Once this has run against an environment,
 * scripts/crawl.py reads OpportunitySource rows instead of sources.json.
 *
 * Usage:
 *   npx tsx prisma/seed-opportunity-sources.ts
 */
import { PrismaClient } from "@prisma/client";
import fs from "node:fs";
import path from "node:path";

const prisma = new PrismaClient();

async function main() {
  const sourcesPath = path.join(__dirname, "..", "scripts", "sources.json");
  const sources: { name: string; url: string }[] = JSON.parse(fs.readFileSync(sourcesPath, "utf-8"));

  for (const source of sources) {
    const existing = await prisma.opportunitySource.findFirst({ where: { url: source.url } });
    if (existing) {
      await prisma.opportunitySource.update({ where: { id: existing.id }, data: { name: source.name } });
      console.log(`Source updated: ${source.name}`);
    } else {
      await prisma.opportunitySource.create({ data: { name: source.name, url: source.url } });
      console.log(`Source created: ${source.name}`);
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
