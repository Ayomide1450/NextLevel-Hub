// CSP origin sources for this app's Content-Security-Policy (assembled in
// src/proxy.ts's buildCspHeader): the static connect-src allowlist, plus the
// helper used to derive a dynamic origin from a configured service URL.
//
// It lives here, free of Next/Prisma imports, so it can be asserted by a plain
// Node test — connect-src is the directive that has broken real features three
// separate times now (Turnstile's challenge XHR, the Sentry ingest origin, and
// the Gemini Live interview socket), always the same way: the third party's
// *script* was allowed while the network call it then makes was not. A missing
// origin here is invisible until a user hits the feature in production, so the
// ones that are load-bearing for a feature get pinned in
// src/lib/__tests__/csp-connect-origins.test.ts.
//
// 'self' and the dynamically-computed Sentry ingest origin are added by
// buildCspHeader itself and are deliberately not in this list.
export const CSP_CONNECT_ORIGINS = [
  // Turnstile's challenge-platform endpoint. The widget's script is allowed via
  // script-src, but it also makes its own XHR/fetch calls to finish a
  // challenge, which connect-src gates. Without this, Turnstile falls back to a
  // broken "troubleshoot" error state on any page that renders it.
  "https://challenges.cloudflare.com",
  "https://static.cloudflareinsights.com",
  "https://cloudflareinsights.com",
  "https://us.i.posthog.com",
  "https://us-assets.i.posthog.com",
  // Vercel's preview-deployment toolbar and its Pusher-backed comments socket.
  "https://vercel.live",
  "wss://ws-us3.pusher.com",
  // The Gemini Live socket the realtime AI interview opens. The browser
  // connects to Google *directly* and by design — a Live session outlives a
  // 300s Vercel function, so there is no server-side relay to proxy it through
  // (see the realtime interview notes in CLAUDE.md). Without this origin every
  // realtime interview dies at "connecting" with a CSP violation.
  "wss://generativelanguage.googleapis.com",
  // GA4's actual event-collection endpoints, which gtag.js calls under the hood.
  "https://www.google-analytics.com",
  "https://region1.google-analytics.com",
  "https://www.googletagmanager.com",
] as const;

/**
 * Reduces a configured service URL (e.g. NEXT_PUBLIC_SUPABASE_URL) to a bare
 * CSP origin, or null if it's unset or unparseable.
 *
 * Returning null rather than throwing is deliberate: buildCspHeader runs on
 * every single request in the Edge runtime, so a malformed or missing env var
 * must degrade to "that origin isn't allowed" — one broken media player — and
 * never to a thrown error that would take down every page on the site.
 *
 * A trailing path/slash is dropped (`new URL().origin`), since a CSP source
 * with a path still parses but narrows matching in surprising ways.
 */
export function parseOriginOrNull(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const { origin } = new URL(url);
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}
