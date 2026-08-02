import bcrypt from "bcryptjs";
import { test, expect } from "@playwright/test";
import { prisma, uniqueEmail, TEST_PASSWORD, getDeviceLoginCode, buildSignedPaystackWebhook, deleteTestUser } from "./helpers";

test.describe("signup -> pay -> premium unlocked", () => {
  const email = uniqueEmail("premium");
  let userId: string;

  test.beforeAll(async () => {
    // Creates the account directly rather than through the signup UI —
    // that full flow (categories -> country -> account -> email
    // verification) is already covered end-to-end by signup-to-apply.spec.ts.
    // This spec's own job is the payment path: initiate a checkout, have the
    // provider confirm it via webhook, and see Premium actually unlock.
    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10);
    const user = await prisma.user.create({
      data: {
        name: "E2E Premium User",
        email,
        passwordHash,
        emailVerified: new Date(),
        profile: { create: { onboardingCompletedAt: new Date() } },
      },
    });
    userId = user.id;
  });

  test.afterAll(async () => {
    await deleteTestUser(email);
    await prisma.$disconnect();
  });

  test("a paid-and-webhook-confirmed payment unlocks Premium", async ({ page }) => {
    await page.goto("/login");
    await page.locator("#login-email").fill(email);
    await page.locator("#login-password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();

    // Fresh browser context = unrecognized device, same as the other spec.
    await expect(page.getByText("Confirm it's you")).toBeVisible({ timeout: 20_000 });
    const deviceCode = await getDeviceLoginCode(userId);
    await page.locator("#login-code").fill(deviceCode);
    // Generous timeout: this submit round-trips through verifyDeviceCode,
    // trustDevice, then a second full authorize() pass inside the real
    // signIn() call — each a real DB round trip, measured at ~9-10s total in
    // a slower network environment, same reasoning as signup-to-apply's
    // "Check your email" timeout.
    await expect(page).toHaveURL(/\/app\/dashboard/, { timeout: 30_000 });

    await page.goto("/app/upgrade");
    await expect(page.getByText("Go unlimited")).toBeVisible();

    // A real checkout would call /api/payments/initialize, which hits
    // Paystack's actual API for a hosted checkout URL — not something to
    // drive in an automated suite. Instead, seed the PENDING row that route
    // would have created, then have the (real) webhook route confirm it,
    // exactly as Paystack's server would call back after a real payment.
    // This exercises the part that actually matters here: signature
    // verification, the idempotent grant logic, and the DB update — not
    // Paystack's own hosted UI.
    const reference = `e2e-${userId}-${Date.now()}`;
    await prisma.payment.create({
      data: { userId, provider: "PAYSTACK", tier: "MONTHLY", reference, amountKobo: 500000, status: "PENDING" },
    });

    const { body, signature } = buildSignedPaystackWebhook(reference);
    const webhookRes = await page.request.post("/api/payments/webhook", {
      data: body,
      headers: { "Content-Type": "application/json", "x-paystack-signature": signature },
    });
    expect(webhookRes.ok()).toBe(true);

    await page.goto("/app/upgrade");
    // Generous timeout: /app/upgrade's own render awaits
    // reconcileStalePaymentsForUser(), which can make its own outbound
    // Paystack call before the page responds — same real-network-latency
    // reasoning as the login/device-verification timeouts fixed earlier.
    await expect(page.getByText("You're on Premium")).toBeVisible({ timeout: 30_000 });

    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.premiumUntil).not.toBeNull();
    expect(user.premiumUntil!.getTime()).toBeGreaterThan(Date.now());

    const payment = await prisma.payment.findUnique({ where: { reference } });
    expect(payment?.status).toBe("SUCCESS");
  });
});
