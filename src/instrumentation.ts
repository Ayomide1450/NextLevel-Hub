import * as Sentry from "@sentry/nextjs";

// Runs once when the server starts (Next.js 15's instrumentation hook).
// IMPORTANT: this file, not a root-level instrumentation.ts, is the one
// Next.js actually loads — a project using the src/ directory convention
// (this one does: src/app, src/proxy.ts, etc.) resolves
// instrumentation.ts from src/ too. A duplicate root instrumentation.ts
// previously held the Sentry.init()/onRequestError logic and was silently
// dead code — Next.js never loaded it, so Sentry.init() never actually ran
// server-side (confirmed by the persistent "[@sentry/nextjs] Could not find
// onRequestError hook" warning on every boot, which was Next.js correctly
// reporting that THIS file — the one it does load — had no such export).
// That's fixed by merging both files' logic here and deleting the root one.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
      enabled: Boolean(process.env.SENTRY_DSN),
      // VERCEL_ENV/VERCEL_GIT_COMMIT_SHA need no NEXT_PUBLIC_ prefix here —
      // unlike the client bundle, server/edge runtimes always have every
      // Vercel system env var available directly. Lets GlitchTip's issue
      // list distinguish a preview-deployment error from a real production
      // one, and tie an error back to the exact commit that shipped it.
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV,
      release: process.env.VERCEL_GIT_COMMIT_SHA,
    });
  }

  if (process.env.NEXT_RUNTIME !== "nodejs") return; // everything below only needs to run once, in the Node runtime

  // Catches a missing required env var immediately in the logs at boot,
  // instead of as a confusing runtime crash the first time a specific
  // feature is used (which is how every missing-env-var issue in this
  // project has surfaced so far).
  const required = ["DATABASE_URL", "NEXTAUTH_SECRET", "NEXTAUTH_URL"];
  const missing = required.filter((key) => !process.env[key]);

  if (missing.length > 0) {
    console.error(
      `\n⚠️  Missing required environment variable(s): ${missing.join(", ")}\n` +
      `The app will likely fail at runtime wherever these are used. Check your .env file (or Vercel's Environment Variables).\n`
    );
  }

  // These aren't strictly required to boot, but every feature that needs
  // them fails silently/confusingly without this warning up front.
  const recommended: Record<string, string> = {
    GROQ_API_KEY: "AI features (Resume Studio, Cover Letters, AI Coach) will be disabled",
    RESEND_API_KEY: "Emails (verification, password reset, alerts) will not send",
    PAYSTACK_SECRET_KEY: "Payments/Premium upgrade will not work",
  };
  for (const [key, consequence] of Object.entries(recommended)) {
    if (!process.env[key]) {
      console.warn(`ℹ️  ${key} is not set — ${consequence}.`);
    }
  }
}

// Captures errors from Server Components, middleware, and route handlers
// that Next.js's own request lifecycle surfaces.
export const onRequestError = Sentry.captureRequestError;
