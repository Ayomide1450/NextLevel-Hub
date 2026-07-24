import * as Sentry from "@sentry/nextjs";

// The installed @sentry/nextjs version requires Sentry.init to run
// directly inside register() itself — separate sentry.server.config.ts /
// sentry.edge.config.ts files (an older pattern) trigger a build warning
// and aren't reliably picked up. Everything lives here now.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
      enabled: Boolean(process.env.SENTRY_DSN),
    });
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
      enabled: Boolean(process.env.SENTRY_DSN),
    });
  }
}

// Captures errors from Server Components, middleware, and route handlers
// that Next.js's own request lifecycle surfaces.
export const onRequestError = Sentry.captureRequestError;
