/**
 * One-time bootstrap for the built-in Team Chat channels. Safe to re-run —
 * upserts by slug, so it never creates duplicates.
 *
 * Usage:
 *   npx tsx prisma/seed-team-chat-channels.ts
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const BUILT_IN_CHANNELS = [
  { slug: "general", name: "General", topic: "Team-wide chat, reports, and handoffs.", minRank: "STAFF" as const },
  { slug: "announcements", name: "Announcements", topic: "Manager+ broadcasts — everyone reads, only Manager+ posts.", minRank: "STAFF" as const },
  { slug: "managers", name: "Managers", topic: "Manager+ discussion.", minRank: "MANAGER" as const },
  { slug: "masters", name: "Masters", topic: "Master+ discussion.", minRank: "MASTER" as const },
  { slug: "web-master", name: "Web Master", topic: "Web Master's own space.", minRank: "WEB_MASTER" as const },
];

async function main() {
  for (const channel of BUILT_IN_CHANNELS) {
    const result = await prisma.channel.upsert({
      where: { slug: channel.slug },
      update: { name: channel.name, topic: channel.topic, minRank: channel.minRank },
      create: { ...channel, isCustom: false },
    });
    console.log(`Channel ready: ${result.slug} (${result.name})`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
