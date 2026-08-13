/**
 * Read-only lookup for the new-device login verification code
 * (device-trust.ts) — for when the account's email isn't a real mailbox
 * you can check (e.g. the qa.tester@nextlevelhub.xyz test account from
 * seed-test-user.ts). Prints the most recent still-valid code for that
 * user, if one exists. Never creates or modifies anything.
 *
 * Usage:
 *   npx tsx prisma/get-verification-code.ts you@email.com
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const [email] = process.argv.slice(2);
  if (!email) {
    console.error("Usage: npx tsx prisma/get-verification-code.ts you@email.com");
    process.exit(1);
  }

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) {
    console.error(`No user found for ${email}.`);
    process.exit(1);
  }

  const code = await prisma.loginVerificationCode.findFirst({
    where: { userId: user.id, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });

  if (!code) {
    console.error(`No active (unexpired) verification code for ${email} right now — it may have expired or already been used. Try logging in again to generate a fresh one, then re-run this immediately.`);
    process.exit(1);
  }

  console.log(`Verification code for ${email}: ${code.code}`);
  console.log(`Expires at: ${code.expiresAt.toISOString()}`);
  console.log(`Attempts so far: ${code.attempts}/5`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
