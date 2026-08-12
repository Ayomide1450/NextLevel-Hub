import { test, expect } from "@playwright/test";
import { prisma, uniqueEmail, TEST_PASSWORD, getEmailVerificationCode, getDeviceLoginCode, deleteTestUser, deleteTestOpportunity } from "./helpers";

test.describe("signup -> apply", () => {
  const email = uniqueEmail("apply");
  const name = "E2E Applicant";
  let opportunityId: string;

  test.beforeAll(async () => {
    // A dedicated INTERNAL-application-method fixture, with no screening
    // questions — keeps this spec focused on the signup->apply path itself
    // rather than also exercising the (separately meaningful, but not this
    // test's concern) screening-question and file-upload UI.
    const opportunity = await prisma.opportunity.create({
      data: {
        title: "E2E Test Fellowship",
        organization: "E2E Test Org",
        description: "A fixture opportunity created by the signup-to-apply e2e spec.",
        category: "FELLOWSHIP",
        applicationMethod: "INTERNAL",
        status: "PUBLISHED",
      },
    });
    opportunityId = opportunity.id;
  });

  test.afterAll(async () => {
    await deleteTestOpportunity(opportunityId);
    await deleteTestUser(email);
    await prisma.$disconnect();
  });

  test("a new user can sign up, verify, log in, and submit an internal application", async ({ page }) => {
    await page.goto("/signup");

    // Step 1: opportunity-type picks
    await page.getByRole("button", { name: "Scholarships" }).click();
    await page.getByRole("button", { name: "Continue" }).click();

    // Step 2: country
    await page.locator("#signup-country").selectOption("Nigeria");
    await page.getByRole("button", { name: "Continue" }).click();

    // Step 3: teaser screen
    await page.getByRole("button", { name: "Save these matches — create account" }).click();

    // Step 4: the actual account form
    await page.locator("#signup-name").fill(name);
    await page.locator("#signup-email").fill(email);
    await page.locator("#signup-password").fill(TEST_PASSWORD);
    await page.locator("#signup-confirm-password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();

    // "Check your email" screen — verify via the in-page 6-digit code
    // instead of the separate /verify-email/[token] link, since it's right
    // here and exercises the same /api/auth/verify-email-code endpoint.
    // Generous timeout: registerUser() awaits sendVerificationEmail(),
    // which tries SES first — SES rejects @example.com test addresses (and,
    // while the account is in its sending sandbox, any unverified address)
    // outright, so every run here pays that round trip before falling back
    // to Resend (its own internal timeout), routinely pushing this step
    // past Playwright's 5s default in whatever network sits between this
    // machine and Supabase/SES/Resend.
    await expect(page.getByText("Check your email")).toBeVisible({ timeout: 20_000 });
    const verificationCode = await getEmailVerificationCode(email);
    await page.locator('input[placeholder="123456"]').fill(verificationCode);
    // Same reasoning as above — several sequential DB round trips before the redirect fires.
    await expect(page).toHaveURL(/\/login\?verified=1/, { timeout: 15_000 });

    // This spec is about signup -> apply, not the (separately meaningful)
    // first-login onboarding wizard — skip straight past it by marking
    // onboarding complete and pre-seeding a resume, same as a returning
    // user who already filled that in.
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    await prisma.profile.upsert({
      where: { userId: user.id },
      update: { onboardingCompletedAt: new Date(), resumeUrl: "e2e-fixture-resume.pdf" },
      create: { userId: user.id, onboardingCompletedAt: new Date(), resumeUrl: "e2e-fixture-resume.pdf" },
    });

    // Log in — a fresh browser context is, correctly, an unrecognized
    // device, so this exercises the real new-device email-code challenge.
    await page.locator("#login-email").fill(email);
    await page.locator("#login-password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();

    await expect(page.getByText("Confirm it's you")).toBeVisible({ timeout: 20_000 });
    const deviceCode = await getDeviceLoginCode(user.id);
    await page.locator("#login-code").fill(deviceCode);

    // Same reasoning as the other device-code submit timeouts in this suite.
    await expect(page).toHaveURL(/\/app\/dashboard/, { timeout: 30_000 });

    // The actual application
    await page.goto(`/app/opportunities/${opportunityId}/apply`);
    await page.getByRole("button", { name: "Submit application" }).click();
    await expect(page.getByText("Application submitted")).toBeVisible();

    const application = await prisma.application.findFirst({ where: { userId: user.id, opportunityId } });
    expect(application).not.toBeNull();
  });
});
