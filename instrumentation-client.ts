import posthog from "posthog-js";
import * as Sentry from "@sentry/nextjs";
import { getStoredConsent, CONSENT_CHANGED_EVENT } from "@/lib/cookie-consent";

// Sentry client-side init — requires `npm install @sentry/nextjs` and
// NEXT_PUBLIC_SENTRY_DSN. Silently does nothing without it (enabled: false),
// same pattern as the PostHog init below.
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
  enabled: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
  // React 18 can "recover" from a hydration mismatch by silently discarding
  // the server HTML and re-rendering client-side, without ever throwing a
  // catchable exception — Sentry's default global error/rejection listeners
  // (always on) only see a genuine uncaught throw, so a soft mismatch like
  // this would otherwise be invisible to error tracking even though it's a
  // real bug (server and client render disagreed about something). React
  // still logs these via console.error either way, so capturing console
  // errors is what closes that gap. beforeSend below keeps this from also
  // turning into a firehose of every unrelated console.error in the app —
  // real thrown exceptions (Sentry's normal, primary capture path) are
  // never touched by this filter, only the console-sourced "message" events
  // this integration produces.
  integrations: [Sentry.captureConsoleIntegration({ levels: ["error"] })],
  beforeSend(event, hint) {
    const isConsoleCapture = hint?.originalException === undefined && event.logentry;
    if (!isConsoleCapture) return event; // a real exception — always let it through
    const text = JSON.stringify(event.logentry).toLowerCase();
    const looksLikeHydrationIssue = text.includes("hydrat") || text.includes("did not match") || text.includes("content does not match");
    return looksLikeHydrationIssue ? event : null;
  },
});

// Required for the SDK to instrument App Router client-side navigations —
// without this export, Sentry warns on every build.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;

// Runs once, client-side, before the app renders — Next.js 15.3+'s
// dedicated file for this, simpler than the old provider-wrapper pattern.
// Requires `npm install posthog-js` (a new dependency this environment
// can't install directly) plus NEXT_PUBLIC_POSTHOG_KEY and
// NEXT_PUBLIC_POSTHOG_HOST in your environment variables.
if (process.env.NEXT_PUBLIC_POSTHOG_KEY) {
  posthog.init(process.env.NEXT_PUBLIC_POSTHOG_KEY, {
    api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com",
    defaults: "2026-01-30",
    // App Router is a client-side SPA after first load — the default
    // pageview capture only fires once, on init. A dedicated tracker
    // component (below) handles subsequent route changes instead.
    capture_pageview: false,
    person_profiles: "identified_only", // don't create anonymous profiles for every visitor — only for people who actually sign up
    // Consent-gated: stays fully inactive (no requests, no cookies set)
    // until the cookie banner is explicitly accepted — previously started
    // capturing on every single page load regardless of the banner's own
    // "no tracking cookies" claim. capture()/$pageview calls elsewhere are
    // automatic no-ops while opted out, so no other file needs to check
    // consent itself.
    opt_out_capturing_by_default: getStoredConsent() !== "accepted",
  });

  if (typeof window !== "undefined") {
    window.addEventListener(CONSENT_CHANGED_EVENT, ((event: CustomEvent<"accepted" | "rejected">) => {
      if (event.detail === "accepted") posthog.opt_in_capturing();
      else posthog.opt_out_capturing();
    }) as EventListener);
  }
}
