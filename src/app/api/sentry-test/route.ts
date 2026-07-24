import * as Sentry from "@sentry/nextjs";

// TEMPORARY — visit this URL once to confirm Sentry is receiving errors,
// then delete this whole file. Not linked from anywhere in the app, but
// still a real route while it exists, so don't leave it in production.
export async function GET() {
  Sentry.captureException(new Error("Sentry test error — safe to ignore, confirms error reporting is wired up correctly"));
  await Sentry.flush(2000); // wait for the event to actually send before the serverless function exits
  throw new Error("This is a deliberate test error to confirm Sentry is working.");
}
