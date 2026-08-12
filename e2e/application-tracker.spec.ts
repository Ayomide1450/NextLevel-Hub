import bcrypt from "bcryptjs";
import { test, expect } from "@playwright/test";
import { prisma, uniqueEmail, TEST_PASSWORD, getDeviceLoginCode, deleteTestUser, deleteTestOpportunity } from "./helpers";

// Smoke coverage for the recruiter Application tracker's List/Board toggle
// (src/app/recruiter/(dashboard)/applicants/[opportunityId]/) — previously
// only manually live-verified per handoff notes, no browser-level coverage.
// Fixtures are seeded directly via Prisma (recruiter + candidate + a real
// Application row) rather than driving the full recruiter-signup and
// candidate-apply flows through the UI — those are separately meaningful
// paths already covered by other specs; this one is about the tracker
// itself rendering the same applicant in both views.
test.describe("recruiter application tracker", () => {
  const recruiterEmail = uniqueEmail("tracker-recruiter");
  const candidateEmail = uniqueEmail("tracker-candidate");
  let recruiterId: string;
  let candidateId: string;
  let opportunityId: string;

  test.beforeAll(async () => {
    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10);

    const recruiter = await prisma.user.create({
      data: { name: "E2E Recruiter", email: recruiterEmail, passwordHash, role: "RECRUITER", emailVerified: new Date() },
    });
    recruiterId = recruiter.id;
    // Real recruiter signups start companyVerified: false / verificationStatus:
    // "PENDING" and get redirected to /recruiter/verify-company until an admin
    // approves them (see Profile.companyVerified) — bypassed here the same way
    // signup-to-apply.spec.ts bypasses onboarding, since company verification
    // is a separately meaningful flow this spec isn't about.
    await prisma.profile.create({
      data: { userId: recruiter.id, company: "E2E Test Org", companyVerified: true, verificationStatus: "APPROVED" },
    });

    const candidate = await prisma.user.create({
      data: { name: "E2E Candidate", email: candidateEmail, passwordHash, role: "USER", emailVerified: new Date() },
    });
    candidateId = candidate.id;

    const opportunity = await prisma.opportunity.create({
      data: {
        title: "E2E Tracker Test Role",
        organization: "E2E Test Org",
        description: "A fixture opportunity created by the application-tracker e2e spec.",
        category: "JOB",
        applicationMethod: "INTERNAL",
        status: "PUBLISHED",
        submittedBy: recruiterId,
      },
    });
    opportunityId = opportunity.id;

    await prisma.application.create({
      data: { userId: candidateId, opportunityId, status: "APPLIED" },
    });
  });

  test.afterAll(async () => {
    // Application has no onDelete: Cascade back to Opportunity (deliberately —
    // this app never hard-deletes an Opportunity from user-facing code, see
    // CLAUDE.md's soft-delete convention), so the FK requires deleting the
    // Application row first or deleteTestOpportunity fails outright.
    await prisma.application.deleteMany({ where: { opportunityId } });
    await deleteTestOpportunity(opportunityId);
    await deleteTestUser(recruiterEmail);
    await deleteTestUser(candidateEmail);
    await prisma.$disconnect();
  });

  test("recruiter sees the same applicant in both List and Board view", async ({ page }) => {
    // Recruiter is still a Role on the regular User model (see CLAUDE.md),
    // so this goes through the same credentials provider + new-device
    // challenge as any other account — a fresh browser context is
    // correctly an unrecognized device.
    await page.goto("/login");
    await page.locator("#login-email").fill(recruiterEmail);
    await page.locator("#login-password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();

    // Same generous timeout reasoning as signup-to-apply.spec.ts: several
    // sequential DB round trips (credential check, device-trust lookup,
    // verification-code upsert, an awaited email send that tries Resend
    // then falls back to Brevo) sit behind this button before it resolves.
    await expect(page.getByText("Confirm it's you")).toBeVisible({ timeout: 45_000 });
    const deviceCode = await getDeviceLoginCode(recruiterId);
    await page.locator("#login-code").fill(deviceCode);

    // proxy.ts redirects a RECRUITER-role user away from /app/* to
    // /recruiter/dashboard (see CLAUDE.md) — this is itself part of what
    // confirms the login actually landed as the recruiter identity.
    await expect(page).toHaveURL(/\/recruiter\/dashboard/, { timeout: 45_000 });

    await page.goto(`/recruiter/applicants/${opportunityId}`);
    await expect(page.getByText("E2E Candidate")).toBeVisible({ timeout: 30_000 });

    // Toggle to Board (Kanban) view via the visible List/Board switch
    // (ApplicantFilters.tsx — a <button> that updates the `view` search
    // param client-side, not a plain <a>).
    await page.getByRole("button", { name: "Board" }).click();
    await expect(page).toHaveURL(/view=board/, { timeout: 30_000 });
    await expect(page.getByText("E2E Candidate")).toBeVisible({ timeout: 30_000 });

    // And back to List, confirming the toggle round-trips cleanly.
    await page.getByRole("button", { name: "List" }).click();
    await expect(page).toHaveURL(/view=list/, { timeout: 30_000 });
    await expect(page.getByText("E2E Candidate")).toBeVisible({ timeout: 30_000 });
  });
});
