/**
 * Hard-deletes a real User row by email, with everything that cascades
 * from it (accounts, sessions, applications, resumes, etc. — see
 * schema.prisma, every User relation is onDelete: Cascade). Deliberately
 * NOT wired to run from an agent session — permanent data deletion is
 * something a human triggers directly, this script/workflow exists so
 * that human action is a one-click "Run workflow" instead of a manual
 * psql session.
 *
 * Built specifically to clean up prisma/seed-test-user.ts's test account
 * after it was accidentally created against production instead of dev's
 * own separate database — not a general-purpose admin tool, use with
 * real care.
 *
 * Usage:
 *   npx tsx prisma/delete-user-by-email.ts you@email.com
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const [email] = process.argv.slice(2);
  if (!email) {
    console.error("Usage: npx tsx prisma/delete-user-by-email.ts you@email.com");
    process.exit(1);
  }

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) {
    console.log(`No user found for ${email} — nothing to delete.`);
    return;
  }

  await prisma.user.delete({ where: { id: user.id } });
  console.log(`Deleted user ${email} (id: ${user.id}) and everything cascading from it.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
