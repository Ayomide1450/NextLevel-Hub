/**
 * Creates (or resets) a real, ready-to-use customer account — bypassing
 * signup entirely, which means it also bypasses Turnstile. Exists
 * specifically for "signup itself is broken/blocked right now, I need a
 * working login to test with" — a normal `/signup` submission is not an
 * option in that situation by definition. emailVerified is set to now, so
 * this account can log in immediately with no verification-code step.
 *
 * Usage:
 *   npx tsx prisma/seed-test-user.ts you@email.com "a-strong-password" ["Display Name"]
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const [email, password, name] = process.argv.slice(2);
  if (!email || !password) {
    console.error('Usage: npx tsx prisma/seed-test-user.ts you@email.com "password" ["Display Name"]');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error("Password must be at least 8 characters.");
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const user = await prisma.user.upsert({
    where: { email: email.toLowerCase() },
    update: {
      passwordHash,
      emailVerified: new Date(),
      suspended: false,
      lockedUntil: null,
      failedLoginCount: 0,
      forcePasswordReset: false,
    },
    create: {
      email: email.toLowerCase(),
      name: name || "Test User",
      passwordHash,
      emailVerified: new Date(),
      role: "USER",
    },
  });

  console.log(`Test account ready — log in at /login with:`);
  console.log(`  email:    ${user.email}`);
  console.log(`  password: ${password}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
