/**
 * Read-only search for User rows by a substring match on email or name —
 * for finding a stray/test account (e.g. one created by curl-ing
 * /api/auth/register directly) before deleting it with
 * delete-user-by-email.ts. Never modifies anything.
 *
 * Usage:
 *   npx tsx prisma/find-users.ts curl
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const [query] = process.argv.slice(2);
  if (!query) {
    console.error("Usage: npx tsx prisma/find-users.ts <search term>");
    process.exit(1);
  }

  const users = await prisma.user.findMany({
    where: {
      OR: [
        { email: { contains: query, mode: "insensitive" } },
        { name: { contains: query, mode: "insensitive" } },
      ],
    },
    select: { id: true, email: true, name: true, role: true, emailVerified: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  if (users.length === 0) {
    console.log(`No users found matching "${query}".`);
    return;
  }

  console.log(`${users.length} user(s) matching "${query}":`);
  for (const u of users) {
    console.log(`  ${u.email} | name: ${u.name ?? "(none)"} | role: ${u.role} | verified: ${u.emailVerified ? "yes" : "no"} | created: ${u.createdAt.toISOString()} | id: ${u.id}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
