import bcrypt from "bcryptjs";
import { test, expect } from "@playwright/test";
import { prisma, deleteTestAdmin } from "./helpers";

// Smoke coverage for the admin Team Chat platform (see CLAUDE.md's "Internal
// admin team chat platform" section) — previously only manually
// live-verified, no browser-level coverage at all. Scoped to the "general"
// channel (minRank STAFF, matches prisma/seed-team-chat-channels.ts), which
// every admin can post to regardless of rank, so this doesn't need to also
// stand up a MANAGER+ fixture just to exercise the send path.
test.describe("admin team chat", () => {
  const email = `e2e-teamchat-${Date.now()}@example.com`;
  const password = "TestPassw0rd!23";
  const messageContent = `E2E smoke test message ${Date.now()}`;
  let adminId: string;

  test.beforeAll(async () => {
    const passwordHash = await bcrypt.hash(password, 10);
    const admin = await prisma.adminUser.create({
      data: {
        name: "E2E Team Chat Admin",
        email,
        passwordHash,
        role: "STAFF",
        // Bypasses AdminShellClient's redirect-to-/admin/profile gate (see
        // schema.prisma's comment on AdminUser.image) — any non-null URL
        // satisfies it, the image is never actually rendered by this spec.
        image: "https://example.com/e2e-fixture-avatar.png",
      },
    });
    adminId = admin.id;

    // Self-contained regardless of whether prisma/seed-team-chat-channels.ts
    // has been run against whatever DB this spec runs on — same upsert the
    // real seed script does, scoped to just the one channel this spec needs.
    await prisma.channel.upsert({
      where: { slug: "general" },
      update: {},
      create: { slug: "general", name: "General", topic: "Team-wide chat, reports, and handoffs.", minRank: "STAFF", isCustom: false, isDm: false },
    });
  });

  test.afterAll(async () => {
    await prisma.channelMessage.deleteMany({ where: { senderId: adminId } });
    await deleteTestAdmin(email);
    await prisma.$disconnect();
  });

  test("an admin can log in, open the general channel, and post a message", async ({ page }) => {
    await page.goto("/admin/login");
    await page.locator("#admin-login-email").fill(email);
    await page.locator("#admin-login-password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/admin/, { timeout: 45_000 });

    await page.goto("/admin/team-chat");
    // ChannelSidebarSection switches channels client-side via a <button>,
    // not a <Link> (no per-channel URL) — "General" is the seeded display
    // name (see prisma/seed-team-chat-channels.ts).
    await page.getByRole("button", { name: "General" }).click();

    const composer = page.getByPlaceholder("Message General...");
    await expect(composer).toBeVisible({ timeout: 30_000 });
    await composer.fill(messageContent);
    await page.getByRole("button", { name: "Send" }).click();

    // ChannelView is polling-based (see CLAUDE.md), not realtime — the
    // sent message still needs to actually render, which is the real
    // assertion here (a 200 from the POST route alone wouldn't catch a
    // rendering regression).
    await expect(page.getByText(messageContent)).toBeVisible({ timeout: 30_000 });

    const stored = await prisma.channelMessage.findFirst({ where: { senderId: adminId, content: messageContent } });
    expect(stored).not.toBeNull();
  });
});
