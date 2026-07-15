// Runs once when the server starts (Next.js 15's instrumentation hook) —
// catches a missing required env var immediately in the logs at boot,
// instead of as a confusing runtime crash the first time a specific feature
// is used (which is how every missing-env-var issue in this project has
// surfaced so far).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return; // only run this once, in the Node runtime, not Edge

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
