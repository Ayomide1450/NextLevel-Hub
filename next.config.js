const { withSentryConfig } = require("@sentry/nextjs");

const SHARP_NATIVE_GLOBS = [
  "./node_modules/@img/sharp-linux-x64/**",
  "./node_modules/@img/sharp-libvips-linux-x64/**",
];

const EXCLUDED_SHARP_NATIVE_GLOBS = [
  "./node_modules/@img/sharp-linuxmusl-x64/**",
  "./node_modules/@img/sharp-libvips-linuxmusl-x64/**",
];

const SHARP_ROUTES = [
  "/api/opportunities/[id]",
  "/api/recruiter/opportunities",
  "/api/recruiter/opportunities/[id]",
  "/api/admin/opportunities",
  "/api/admin/generate-opportunity-image",
  "/api/admin/channels/[id]/attachments",
  "/api/admin/tasks/[id]/attachments",
  "/api/profile/avatar",
  "/api/admin/profile/avatar",
  "/api/contact",
  "/api/cron/synthetic-checks",
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // NOTE: jsdom was tried here for src/lib/adhoc-crawl.ts's Readability-based
  // article extraction and failed live in production with
  // ERR_REQUIRE_ESM (one of jsdom's transitive deps, @exodus/bytes, is
  // ESM-only, and Turbopack's own require-shim for serverExternalPackages
  // entries can't do that interop). Adding jsdom to serverExternalPackages
  // did NOT fix it — same "marking it external doesn't help" story as
  // sharp's issue just below. Replaced jsdom with `linkedom` instead (no
  // config needed) rather than fighting the bundler further — see
  // adhoc-crawl.ts's own comment. Left this note here so a future jsdom
  // reintroduction doesn't repeat the same two failed attempts.
  // sharp (src/lib/supabase.ts's rehostExternalOpportunityImage/crop paths,
  // used by every image-upload route: opportunity images, avatars, resume/
  // application-document handling, team-chat/task attachments, AI-generated
  // opportunity images) ships prebuilt native bindings per platform
  // (@img/sharp-linux-x64 etc.). sharp is already externalized by Next's
  // server bundler by default (confirmed live — the runtime error itself
  // says "Failed to load external module sharp-..."), so adding it to
  // serverExternalPackages changed nothing; the real gap is one step later,
  // in Vercel's output file tracing (@vercel/nft) deciding which files ship
  // inside the deployed function bundle. Static analysis of sharp/libvips's
  // dynamic dlopen() calls misses the native .so file, so it's silently
  // left out of the bundle — surfaces in production as "Could not load the
  // sharp module using the linux-x64 runtime / ERR_DLOPEN_FAILED:
  // libvips-cpp.so...: cannot open shared object file", confirmed live on
  // /api/admin/opportunities even after the serverExternalPackages change
  // deployed. outputFileTracingIncludes force-includes the actual glibc
  // native binary directories (Vercel's Node runtime is Amazon Linux 2 /
  // glibc) so the file is physically present at runtime regardless of what
  // tracing inferred. outputFileTracingExcludes keeps the unused musl
  // binaries out of every function bundle — they added ~19MB per route
  // and were the bulk of the remaining Function Storage usage.
  //
  // Scoped to only the routes that actually call a sharp-touching
  // src/lib/supabase.ts function (rehostExternalOpportunityImage,
  // generateOpportunityImage, uploadAvatar, uploadTeamChatFile,
  // uploadContactAttachment) — NOT "/**". A blanket "/**" here was
  // duplicating this ~19MB @img directory into all 180+ API route bundles
  // (most of which import src/lib/supabase.ts for unrelated storage
  // helpers, or don't import it at all), which is what actually blew
  // through Vercel's Function Storage cap — not the app's real image
  // volume. Add a new route to SHARP_ROUTES if a future route starts calling
  // one of those functions.
  //
  // sharp itself is now a lazy `await import("sharp")` inside those three
  // functions (not a top-level import in supabase.ts) — a top-level import
  // pulled sharp into EVERY file that imported anything at all from
  // supabase.ts, including page routes that only wanted an unrelated
  // storage helper (contact-messages, company-verifications, app/settings
  // each imported just getContactAttachmentSignedUrl/getResumeSignedUrl-style
  // functions, never an image one) and were never going to be added to this
  // list. Those pages crashed with the same ERR_DLOPEN_FAILED in production
  // despite never calling a sharp-touching function. The lazy import means
  // only a request that actually reaches one of the three functions below
  // needs sharp's native binary present — which is exactly what this list
  // covers — so page routes are unaffected regardless of what they import
  // from this module.
  outputFileTracingIncludes: Object.fromEntries(
    SHARP_ROUTES.map((route) => [route, SHARP_NATIVE_GLOBS]),
  ),
  outputFileTracingExcludes: Object.fromEntries(
    SHARP_ROUTES.map((route) => [route, EXCLUDED_SHARP_NATIVE_GLOBS]),
  ),
  images: {
    // Scoped to just our own storage. Admin/recruiter-pasted opportunity
    // image URLs used to be allowed through unrestricted (any https:// host)
    // so next/image's /_next/image endpoint could render them directly —
    // an effectively-open image proxy (SSRF/DoS surface, since the server
    // fetches whatever URL is pasted). rehostExternalOpportunityImage in
    // src/lib/supabase.ts now downloads and re-encodes any pasted URL into
    // this bucket at write time (same path the AI-generated-image feature
    // already used), so imageUrl only ever points here by the time it
    // reaches next/image — nothing else needs to be allowed anymore.
    remotePatterns: [{ protocol: "https", hostname: "**.supabase.co" }],
  },
  // CORS: deliberately not configured — no Access-Control-Allow-Origin
  // header should be added anywhere, so browsers block cross-origin reads
  // of this site's API by default. (A stray blanket header here previously
  // contradicted this comment — removed; see git history if a future public
  // partner API needs one, scoped to only the specific routes that need it.)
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
          // camera/microphone must stay allowed for self (and Daily.co's
          // embedded frame) — the AI Voice Interview (getUserMedia audio)
          // and the recruiter interview room (getUserMedia audio+video,
          // framed via https://*.daily.co below) both genuinely need them.
          // An unconditional camera=()/microphone=() here silently breaks
          // both features in production with no error a user could act on.
          { key: "Permissions-Policy", value: 'camera=(self "https://*.daily.co"), microphone=(self "https://*.daily.co"), geolocation=()' },
          // Content-Security-Policy is NOT set here on purpose — a static,
          // build-time header can't hand out a per-request nonce, so it's
          // generated in src/proxy.ts instead (see buildCspHeader there),
          // which now uses a nonce on script-src instead of 'unsafe-inline'
          // 'unsafe-eval'. Setting it in both places would send two
          // Content-Security-Policy headers, which browsers intersect in
          // ways that are easy to get wrong — one source of truth only.
          // Forces HTTPS for a year, including subdomains — only meaningful
          // once actually served over HTTPS (Vercel does this by default).
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains; preload" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};
module.exports = withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  // Routes client-side Sentry envelopes through this same-origin path instead
  // of POSTing to Sentry's ingest host directly, so ad blockers that block
  // anything "sentry"/"ingest"-looking (common on real blocklists) don't
  // silently drop error reports. Deliberately placed under /api/ — this
  // repo's Turbopack build has a documented incompatibility where client-side
  // event recording breaks if src/proxy.ts's middleware intercepts the tunnel
  // route, and proxy.ts's own matcher already excludes everything under
  // /api/, so this needs no middleware changes to be safe.
  tunnelRoute: "/api/monitoring-tunnel",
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
