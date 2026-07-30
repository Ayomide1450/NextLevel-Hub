import { defineConfig, devices } from "@playwright/test";

// Runs against a real `next dev` instance and the real database (Prisma
// helpers in e2e/helpers.ts create/tear down their own throwaway fixtures
// by unique email, rather than needing a separate seeded test DB). Email
// delivery and login-time device-verification codes aren't read from a
// real inbox — the specs query the DB directly for the token/code, which
// is the standard way to E2E-test an email-gated flow without wiring up a
// mailbox integration.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false, // specs share one dev server/DB; avoid two signups racing the same fixtures
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  timeout: 60_000,
  use: {
    baseURL: "http://localhost:3100",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Needed for the AI Voice Interview spec: getUserMedia({ audio: true })
        // would otherwise hang on a real permission prompt with nothing to
        // grant it. --use-fake-device-for-media-stream feeds MediaRecorder a
        // synthetic tone instead of real microphone input (the transcript
        // itself is meaningless, but that's fine — the spec is a smoke test
        // of the recording/transcribe/review state machine, not of Groq
        // Whisper's accuracy). grantPermissions is the Playwright-side half;
        // the Chromium flag is what actually satisfies the browser API.
        permissions: ["microphone"],
        launchOptions: {
          args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
        },
      },
    },
  ],
  webServer: {
    command: "npm run dev -- -p 3100",
    url: "http://localhost:3100",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      // Both blank: TurnstileWidget renders nothing without a site key, and
      // verifyTurnstile() fails open without a secret key (see
      // src/lib/turnstile.ts) — signup works with no CAPTCHA interaction
      // needed, without ever touching the real Cloudflare keys in .env.
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "",
      TURNSTILE_SECRET_KEY: "",
    },
  },
});
