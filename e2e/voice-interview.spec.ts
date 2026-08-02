import bcrypt from "bcryptjs";
import { test, expect } from "@playwright/test";
import { prisma, uniqueEmail, TEST_PASSWORD, getDeviceLoginCode, deleteTestUser } from "./helpers";

// Smoke coverage for the AI Voice Interview flow: real mic permission grant
// (via Chromium's fake-device flag, see playwright.config.ts), real
// MediaRecorder capture, real /api/interviews/*/transcribe and /complete
// calls (Groq Whisper + the AI report). The transcript content itself is
// meaningless (fake audio in, fake audio out) — this spec exists to catch
// the actual historical failure mode (silent "Speaking..." hang, no mic
// permission popup, state machine getting stuck), not to grade answers.
test.describe("AI Voice Interview", () => {
  const email = uniqueEmail("interview");
  let userId: string;

  test.beforeAll(async () => {
    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10);
    const user = await prisma.user.create({
      data: {
        name: "E2E Interview User",
        email,
        passwordHash,
        emailVerified: new Date(),
        profile: { create: { onboardingCompletedAt: new Date() } },
      },
    });
    userId = user.id;
  });

  test.afterAll(async () => {
    await prisma.interviewSession.deleteMany({ where: { userId } });
    await deleteTestUser(email);
    await prisma.$disconnect();
  });

  test("record an answer, submit it, and complete the interview", async ({ page }) => {
    // This spec chains two sequential real Groq calls (Whisper transcription,
    // then a text-completion call for the next question) on top of the
    // login/device-verification round trips — well past the suite's default
    // per-test timeout in a slower network environment.
    test.setTimeout(180_000);

    await page.goto("/login");
    await page.locator("#login-email").fill(email);
    await page.locator("#login-password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();

    await expect(page.getByText("Confirm it's you")).toBeVisible({ timeout: 20_000 });
    const deviceCode = await getDeviceLoginCode(userId);
    await page.locator("#login-code").fill(deviceCode);
    // Generous timeout: this submit round-trips through verifyDeviceCode,
    // trustDevice, then a second full authorize() pass inside the real
    // signIn() call — each a real DB round trip, measured at ~9-10s total in
    // a slower network environment, same reasoning as signup-to-apply's
    // "Check your email" timeout.
    await expect(page).toHaveURL(/\/app\/dashboard/, { timeout: 30_000 });

    // Starting via the real API (not the setup wizard UI) — the wizard's
    // own type/role picker is a separate, form-only concern; this spec's
    // job is the live recording session that begins once a session exists.
    const startRes = await page.request.post("/api/interviews", {
      data: { type: "HR", targetQuestions: 4 },
      headers: { "Content-Type": "application/json" },
    });
    expect(startRes.ok()).toBe(true);
    const { id: sessionId } = await startRes.json();

    await page.goto(`/app/interviews/${sessionId}`);
    await expect(page.getByRole("button", { name: /Record Answer/i })).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: /Record Answer/i }).click();
    await expect(page.getByRole("button", { name: /Stop/i })).toBeVisible();
    await page.waitForTimeout(1500); // let MediaRecorder actually capture a couple of chunks of the fake tone

    // Generous timeout: a real, unbounded Groq Whisper API call (no
    // AbortController/timeout set server-side) sits behind this response.
    const transcribeResponse = page.waitForResponse((res) => res.url().includes(`/api/interviews/${sessionId}/transcribe`), {
      timeout: 90_000,
    });
    await page.getByRole("button", { name: /Stop/i }).click();
    const transcribeRes = await transcribeResponse;
    expect(transcribeRes.ok()).toBe(true);

    // "reviewing" state — Submit Answer / Re-record. No assertion on the
    // transcript text itself (fake audio has no real words in it).
    await expect(page.getByRole("button", { name: "Submit Answer" })).toBeVisible({ timeout: 15_000 });

    const turnAfterSubmit = await prisma.interviewTurn.findFirst({ where: { sessionId, turnIndex: 0 } });
    expect(turnAfterSubmit?.answerText).not.toBeNull();

    await page.getByRole("button", { name: "Submit Answer" }).click();

    // "End Interview" only renders in the idle/recording states (see
    // VoiceInterviewPanel) — after Submit Answer the panel cycles through
    // thinking -> speaking (next question) -> idle first (speak() always
    // lands back in idle within ~6s even if TTS is blocked, via its own
    // fallback timer), so wait for Record Answer to reappear rather than
    // clicking End Interview immediately. Generous timeout: this cycle
    // includes a second real Groq call (next-question generation) plus the
    // ~6s TTS fallback.
    await expect(page.getByRole("button", { name: /Record Answer/i })).toBeVisible({ timeout: 30_000 });

    // End here rather than answering all targetQuestions — proves the
    // complete/report path works without needing 4 full record round-trips.
    await page.getByRole("button", { name: "End Interview" }).click();
    await page.getByRole("button", { name: "Yes, end it" }).click();

    await expect(page).toHaveURL(new RegExp(`/app/interviews/${sessionId}/report`), { timeout: 30_000 });

    const session = await prisma.interviewSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe("COMPLETED");
    expect(session.overallScore).not.toBeNull();
  });
});
