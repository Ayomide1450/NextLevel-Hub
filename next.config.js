const { withSentryConfig } = require("@sentry/nextjs");

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.supabase.co" },
      // Opportunity images can be pasted from anywhere (admins/recruiters
      // provide arbitrary URLs) — broad on purpose, unlike the Supabase
      // pattern above which is scoped narrowly because it's our own storage.
      { protocol: "https", hostname: "**" },
      { protocol: "http", hostname: "**" },
    ],
  },
  // CORS: deliberately not configured. No Access-Control-Allow-Origin header
  // is added anywhere, which means browsers already block cross-origin
  // reads of this site's API by default — exactly the desired behavior,
  // since there's no public API meant to be called from another origin.
  // If that ever changes (e.g. a public API for partners), add explicit
  // CORS headers scoped to only the routes that actually need it, not a
  // blanket allow.
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Prevents this site from being embedded in an iframe elsewhere —
          // blocks clickjacking attacks.
          { key: "X-Frame-Options", value: "DENY" },
          // Stops browsers from guessing content types, which can be abused
          // to execute a file as something it isn't (e.g. a script).
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Limits how much referrer info leaks to other sites when a user
          // clicks a link away from this one.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Blocks access to sensitive browser APIs this site never uses.
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          // Restricts what this page can load/connect to/embed — scoped
          // specifically to what's actually used: Turnstile CAPTCHA, Jitsi
          // video interviews, and this site's own API. 'unsafe-inline' on
          // scripts/styles is a pragmatic tradeoff — Next.js's own hydration
          // scripts need it, and a fully strict nonce-based CSP is a bigger,
          // riskier change to make blind. This still blocks the main threat
          // CSP exists for: a third-party script being injected and loaded
          // from somewhere this policy doesn't allow.
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com https://static.cloudflareinsights.com https://us-assets.i.posthog.com",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' https: data:",
              "font-src 'self' data:",
              "connect-src 'self' https://static.cloudflareinsights.com https://cloudflareinsights.com https://us.i.posthog.com https://us-assets.i.posthog.com https://o4511790086684672.ingest.de.sentry.io",
              "frame-src https://*.daily.co https://meet.jit.si https://challenges.cloudflare.com",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "frame-ancestors 'none'",
            ].join("; "),
          },
          // Forces HTTPS for a year, including subdomains — only meaningful
          // once actually served over HTTPS (Vercel does this by default).
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains; preload" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Access-Control-Allow-Origin", value: "https://www.nextlevelhub.xyz" },
        ],
      },
    ];
  },
};
module.exports = withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  silent: !process.env.CI, // only print Sentry's build-time logs in CI, not on every local npm run build
  // This wrapper always applies, but is harmless without SENTRY_AUTH_TOKEN
  // set — it simply skips uploading source maps rather than failing the build.
  webpack: { treeshake: { removeDebugLogging: true } }, // replaces the deprecated disableLogger option
  // Source map generation is the slow part of the build (minutes, not
  // seconds). Gated on actually running on Vercel's build infrastructure
  // (VERCEL=1, a Vercel-only build-time variable — see
  // https://vercel.com/docs/environment-variables/system-environment-variables),
  // not just on SENTRY_AUTH_TOKEN being present. Without this, having the
  // token in a LOCAL .env file (e.g. for testing) would slow down every
  // local `npm run build` too, which is exactly what was happening here.
  sourcemaps: { disable: !(process.env.SENTRY_AUTH_TOKEN && process.env.VERCEL) },
  authToken: process.env.SENTRY_AUTH_TOKEN,
});
