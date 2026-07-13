/**
 * Creates (or promotes) the very first MASTER admin account. There's no
 * self-service admin signup by design — this script is the one-time
 * bootstrap. Every admin created after this can be added through the
 * /admin/admins page instead, once at least one MASTER exists.
 *
 * Usage:
 *   npx tsx prisma/seed-admin.ts "Your Name" you@email.com "a-strong-password"
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const [name, email, password] = process.argv.slice(2);
  if (!name || !email || !password) {
    console.error('Usage: npx tsx prisma/seed-admin.ts "Your Name" you@email.com "password"');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error("Password must be at least 8 characters.");
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const admin = await prisma.adminUser.upsert({
    where: { email: email.toLowerCase() },
    update: { passwordHash, role: "MASTER" },
    create: { name, email: email.toLowerCase(), passwordHash, role: "MASTER" },
  });

  console.log(`Master Admin ready: ${admin.email} (role: ${admin.role})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
