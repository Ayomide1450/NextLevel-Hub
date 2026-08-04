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
  // Requires "Automatically expose System Environment Variables" enabled in
  // Vercel's project settings — without it these are undefined and Sentry
  // just omits the tags, non-fatal either way. Lets the issue list
  // distinguish a preview-deployment error from a real production one, and
  // tie an error back to the exact commit that shipped it.
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.NODE_ENV,
  release: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA,
  // React 18 can "recover" from a hydration mismatch by silently discarding
  // the server HTML and re-rendering client-side, without ever throwing a
  // catchable exception — Sentry's default global error/rejection listeners
  // (always on) only see a genuine uncaught throw, so a soft mismatch like
  // this would otherwise be invisible to error tracking even though it's a
  // real bug (server and client render disagreed about something). React
  // logs these as a plain console.error(string) — no Error object — which is
  // what captureConsoleIntegration below exists to catch.
  //
  // beforeSend's filter logic was wrong in an earlier version of this file:
  // it assumed console-captured events could be recognized by
  // `hint.originalException === undefined`, but that's only true when
  // console.error() is called with a plain string. Checked Sentry's actual
  // captureConsoleIntegration source (node_modules/@sentry/core) to confirm:
  // when console.error() is called WITH an Error object as an argument
  // (extremely common — e.g. NextAuth's own internal `console.error(authErr)`
  // calls), it routes through captureException, not captureMessage, and
  // hint.originalException ends up SET, not undefined — so the old check
  // let every one of those through unfiltered regardless of content. The
  // reliable signal is event.exception: present for anything that carries a
  // real Error object (always worth keeping — these are genuine errors,
  // whether thrown-and-caught or logged via console.error(err)); absent only
  // for plain-string console.error() calls, which is exactly the narrow
  // "hydration mismatch warning" case this integration was added for.
  integrations: [Sentry.captureConsoleIntegration({ levels: ["error"] })],
  beforeSend(event) {
    if (event.exception) return event; // carries a real Error object — always keep
    const text = (event.message || "").toLowerCase();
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
