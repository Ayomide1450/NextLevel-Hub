import { auth } from "@/auth.config";
import { NextResponse } from "next/server";
import { getMaintenanceStateForMiddleware } from "@/lib/maintenance-cache";
import { parseDsnOrigin } from "@/lib/sentry-dsn";
import { CSP_CONNECT_ORIGINS, parseOriginOrNull } from "@/lib/csp-connect-origins";
import { prefersMarkdown } from "@/lib/accept-negotiation";
import { isMarkdownEligible, markdownResponseFor } from "@/lib/markdown-negotiation";

const DEVICE_COOKIE = "nlh_device_id";
const DEVICE_COOKIE_MAX_AGE = 365 * 24 * 60 * 60; // 1 year

// Protects every /app/* and /admin/* route — see Document 03 (Information
// Architecture, section 6: Access Matrix). Unauthenticated users hitting
// /app/* are sent to /login; unauthenticated users hitting /admin/* are sent
// to /admin/login instead — a separate, admin-branded entry point. Non-admins
// who ARE logged in but hit /admin/* are bounced to their own dashboard
// rather than the login page, since logging in again wouldn't help them.
//
// ALSO assigns a stable, long-lived device-id cookie on every visit (see
// src/lib/device-trust.ts) — this replaced an IP-address-based fingerprint
// that turned out to be unreliable on Vercel's edge network / mobile
// carriers, which could report a different IP between two requests from the
// very same browser and once caused a legitimate user to get locked out
// entirely. A cookie is stable regardless of network changes, which is the
// actual reason Google/Facebook-style "new device" checks use one instead of
// the IP address.
// Per-request nonce-based CSP. Previously script-src carried 'unsafe-inline'
// 'unsafe-eval' as a blanket allowance because Next.js's own hydration
// scripts need SOME form of permission and a static, build-time CSP (the old
// next.config.js headers()) can't hand out a per-request nonce. Middleware
// runs per-request, so it can: generate a nonce, put it on the response's
// CSP header, and also forward it on the request headers via x-nonce — that
// second part is what lets Next.js detect the nonce and stamp it onto its
// own framework-injected inline scripts (RSC hydration payloads) automatically,
// documented at https://nextjs.org/docs/app/building-your-application/configuring/content-security-policy.
// style-src: attempted to drop 'unsafe-inline' for a nonce in a prior round
// (see git history) — reverted after a real Playwright run caught 41 CSP
// violations on the homepage alone. Root cause: a nonce only covers
// <style>/<link> elements, never the literal style="" HTML attribute (same
// Safari-driven limitation documented below re: style-src-attr), and Framer
// Motion's `initial`/`animate` props render as real style="" attributes in
// the server-rendered HTML for the very first paint (before hydration takes
// over and Motion switches to direct CSSOM property writes, which style-src
// genuinely doesn't govern) — used site-wide (Stagger, MotionTap,
// ParallaxHeroBoard, DeparturesBoard, TestimonialCarousel, etc.), not just
// the four spots that were manually converted to nonce'd <style> tags.
// Per the CSP spec, 'unsafe-inline' is silently ignored whenever a
// nonce-source is present in the same directive — so simply adding it back
// alongside the nonce would have been a no-op; the nonce itself had to go.
// The four nonce'd <style>-tag conversions (ApplicantRow.tsx, interview
// report page, recruiter analytics funnel, FadeInSection) are harmless to
// leave in place — they work fine under plain 'unsafe-inline' too — but
// style-src itself is back to allowing inline styles broadly until a real
// site-wide Framer Motion audit (or a MotionConfig nonce setup covering
// every SSR'd animated element, not just the one internal <style> tag
// framer-motion's own nonce prop actually covers) makes removing it safe.
function buildCspHeader(nonce: string) {
  const isDev = process.env.NODE_ENV !== "production";
  // Computed from whatever Sentry DSN is actually configured instead of a
  // hardcoded ingest hostname — the client SDK tunnels events through
  // next.config.js's `tunnelRoute` by default (a same-origin path, already
  // covered by 'self' below) so this normally isn't even needed, but it's
  // kept as a safety net for any direct request the SDK makes outside the
  // tunnel, and means a DSN/project rotation never requires touching this
  // file again.
  const errorTrackingOrigin = parseDsnOrigin(process.env.NEXT_PUBLIC_SENTRY_DSN);
  // Our own Supabase storage origin, where every private-bucket signed URL
  // lives. Derived from the configured project URL rather than hardcoded, for
  // the same reason as the Sentry origin above: a project rotation shouldn't
  // require editing this file. Only used by media-src below — images already
  // pass under img-src's broad `https:`, and attachments are opened in a new
  // tab rather than embedded, which CSP doesn't govern at all.
  const storageOrigin = parseOriginOrNull(process.env.NEXT_PUBLIC_SUPABASE_URL);
  return [
    "default-src 'self'",
    // https://vercel.live is Vercel's own preview-deployment toolbar
    // (feedback/comments widget, auto-injected on *.vercel.app preview
    // URLs — not something this app's code loads). It needs script-src for
    // its bundle, connect-src for its Pusher-backed live-comments socket,
    // frame-src for the comment popover, and style-src/font-src for its UI.
    // Harmless to allow in production too since Vercel only injects the
    // widget on preview deployments.
    // 'report-sample' on both directives asks the browser to include a
    // truncated (~40 char) snippet of the actual blocked content in the
    // violation report sent to /api/csp-report — without it, reports only
    // say *that* something was blocked, not *what*, which made a real
    // style-src violation genuinely hard to track down this round (a
    // source-file of just "http://.../:1" with no other detail). Standard,
    // non-weakening CSP keyword — doesn't relax enforcement, just enriches
    // the report.
    // A trickle of script-src "blocked eval" CSP reports from posthog-js is
    // expected here in production and NOT something to chase further — its
    // Toolbar/hedgehog-mode feature probes for eval support at load time
    // and, per PostHog's own docs, gracefully no-ops that one decorative
    // feature when it's blocked; core analytics/pageview capture is
    // unaffected either way (confirmed against
    // https://posthog.com/docs/advanced/content-security-policy and
    // https://github.com/PostHog/posthog-js/issues/1918). Not worth adding
    // 'unsafe-eval' for — that would be a real CSP weakening for an Easter
    // egg nobody here uses.
    // https://www.googletagmanager.com serves both gtag.js and GA4's own
    // sourced script — only loaded client-side, and only after cookie
    // consent (see GoogleAnalytics.tsx), same gate PostHog/session-replay
    // already go through.
    `script-src 'self' 'nonce-${nonce}' 'report-sample'${isDev ? " 'unsafe-eval'" : ""} https://challenges.cloudflare.com https://static.cloudflareinsights.com https://us-assets.i.posthog.com https://vercel.live https://www.googletagmanager.com`,
    `style-src 'self' 'unsafe-inline' 'report-sample' https://vercel.live`,
    "img-src 'self' https: data:",
    "font-src 'self' data: https://vercel.live",
    // media-src was previously unset, which silently meant default-src 'self'
    // and broke audio/video playback in two places that both degrade quietly
    // rather than erroring, so neither was obvious:
    //   - blob: — the turn-based interview plays Groq TTS as
    //     `new Audio(URL.createObjectURL(blob))` (VoiceInterviewPanel). Blocked,
    //     its onerror handler fell back to the browser's own robotic
    //     speechSynthesis voice, so the feature "worked" and nobody saw that the
    //     real AI voice never played once.
    //   - the Supabase storage origin — recruiters review interview recordings
    //     via `<video src={signedUrl}>` (InviteReportClient), which is a
    //     cross-origin media load. Blocked, that player just never plays.
    // A camera self-view uses srcObject, not a URL, and is not CSP-gated — which
    // is why the live self-view always worked and masked both of these.
    `media-src 'self' blob:${storageOrigin ? ` ${storageOrigin}` : ""}`,
    // The static origin list (and why each one is there) lives in
    // @/lib/csp-connect-origins so it can be pinned by a plain Node test —
    // this is the directive that has silently broken a shipped feature three
    // times now. Add new origins there, not here.
    `connect-src 'self'${errorTrackingOrigin ? ` ${errorTrackingOrigin}` : ""} ${CSP_CONNECT_ORIGINS.join(" ")}`,
    "frame-src https://*.daily.co https://meet.jit.si https://challenges.cloudflare.com https://vercel.live",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Sends every real violation (a blocked script, a nonce mismatch on a
    // wrongly-cached page, an injected third-party script) to
    // /api/csp-report in real time — see that route for why this exists:
    // it would have caught the cached-homepage/nonce-mismatch incident the
    // moment the first visitor's browser hit it, not after someone noticed
    // a blank page. report-uri is deprecated in favor of the newer
    // report-to+Report-To-header pattern, but kept here deliberately —
    // report-to support is inconsistent across browsers (notably a long
    // gap in Firefox), while report-uri works everywhere that enforces CSP
    // at all, which matters more for an alerting mechanism than following
    // the newest spec.
    "report-uri /api/csp-report",
  ].join("; ");
}

export default auth(async (req) => {
  const { pathname } = req.nextUrl;

  // App Router page routes (unlike route handlers, which only export the
  // methods they explicitly define) don't method-gate themselves at all —
  // Next.js renders full page content for ANY HTTP method, including
  // OPTIONS/PUT/DELETE, since a page.tsx has no concept of "GET only" the
  // way an exported GET() in route.ts does. Confirmed live: OPTIONS / was
  // returning 200 with the full page HTML. Safe to flatly reject anything
  // but GET/HEAD here — this app has zero Server Actions (no "use server"
  // directives anywhere; every mutation goes through an explicit /api/*
  // route handler instead), so no legitimate request to a page route is
  // ever anything but GET/HEAD in the first place. /api/* routes are
  // unaffected — this proxy's own matcher already excludes them, and they
  // already correctly 405 unlisted methods on their own.
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new NextResponse(null, { status: req.method === "OPTIONS" ? 204 : 405 });
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const cspHeader = buildCspHeader(nonce);
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", cspHeader);

  // Preview deployments are reachable at two hosts: a unique per-deployment
  // URL (e.g. from a CSP report or a shared preview link) and a stable
  // per-branch alias (VERCEL_BRANCH_URL) — the latter is what auth.config.ts
  // deliberately points Google/LinkedIn's OAuth redirect_uri at, since it's
  // the only one that doesn't change on every push and so can actually be
  // registered in each provider's console. Google/LinkedIn's PKCE cookie is
  // host-scoped, so starting sign-in on the per-deployment URL and getting
  // bounced back to the branch-alias URL on callback drops that cookie
  // entirely (Auth.js: "InvalidCheck: pkceCodeVerifier value could not be
  // parsed", shown to the user as a generic server-configuration error).
  // Canonicalizing onto the branch alias before either OAuth button is even
  // clickable closes the gap. Scoped to just the two pages with a Google/
  // LinkedIn button (not every route) so shared per-deployment preview links
  // still work normally for anything that isn't starting an OAuth flow.
  if (
    process.env.VERCEL_ENV === "preview" &&
    process.env.VERCEL_BRANCH_URL &&
    req.nextUrl.hostname !== process.env.VERCEL_BRANCH_URL &&
    (pathname === "/login" || pathname === "/signup")
  ) {
    const canonicalUrl = new URL(pathname + req.nextUrl.search, `https://${process.env.VERCEL_BRANCH_URL}`);
    const response = NextResponse.redirect(canonicalUrl);
    response.headers.set("Content-Security-Policy", cspHeader);
    return response;
  }

  // Requests reaching Vercel's own auto-generated deployment hostname
  // (*.vercel.app) instead of the real custom domain — this happens
  // whenever anything (a stray link, a crawler that discovered the
  // deployment URL directly, an old bookmark) hits the app at that host.
  // Vercel serves identical 200 content there with no redirect/noindex of
  // its own, which both dilutes SEO signal (Google can index the same page
  // at two different URLs) and means the *.vercel.app host was the one
  // actually showing up in search instead of the real domain. 301-redirect
  // it onto the canonical domain — same intent as the apex→www redirect
  // already configured at the Vercel-domain level (Round 30), just for the
  // one host class that isn't a "domain" Vercel's dashboard redirect
  // setting can cover.
  //
  // Real root cause of two earlier failed attempts here (confirmed via a
  // temporary debug header, then removed): req.nextUrl.hostname is
  // normalized by Vercel/Next.js to the project's primary configured
  // domain regardless of which actual domain the request came in on — it
  // reported "nextlevelhub.xyz" even for a request that actually hit
  // next-level-hub-orpin.vercel.app. The real incoming host only ever
  // lives in the Host header itself, not req.nextUrl. That same debug
  // header also confirmed process.env.VERCEL_ENV WAS reporting
  // "production" correctly the whole time — the env check was never the
  // problem, so it's restored here rather than dropped.
  const requestHost = req.headers.get("host") || "";
  if (process.env.VERCEL_ENV === "production" && requestHost.endsWith(".vercel.app")) {
    const canonicalUrl = new URL(pathname + req.nextUrl.search, "https://www.nextlevelhub.xyz");
    const response = NextResponse.redirect(canonicalUrl, 301);
    response.headers.set("Content-Security-Policy", cspHeader);
    return response;
  }

  // Maintenance mode — checked first, before anything else. Toggled from
  // /admin/settings (see src/lib/site-config.ts), which writes to Postgres
  // and mirrors the flag into Redis for this Edge-runtime read — no
  // redeploy needed, and it takes effect within seconds. Falls back to the
  // MAINTENANCE_MODE env var if Redis isn't configured. Admin routes are
  // deliberately excluded so admins can still get in to turn it back off;
  // /support and the maintenance page itself are excluded so a user who's
  // locked out of everything else can still reach help (the floating Help
  // Assistant widget also still works everywhere — its own API routes are
  // under /api/, which this proxy file never touches at all, see the
  // matcher below); /_next and /api/health keep working so the app can
  // still load its own assets and report healthy.
  if (
    pathname !== "/maintenance" &&
    pathname !== "/support" &&
    !pathname.startsWith("/admin") &&
    !pathname.startsWith("/interview") &&
    // /assessment is excluded for the same reason /interview is, and the
    // stakes are slightly higher: an assessment's deadline is stored
    // server-side and keeps running regardless of what the candidate can
    // reach, so locking them out mid-attempt doesn't pause their test — it
    // silently burns it, with no retake available.
    !pathname.startsWith("/assessment") &&
    !pathname.startsWith("/_next") &&
    !pathname.startsWith("/api/health") &&
    (await getMaintenanceStateForMiddleware())
  ) {
    return withDeviceCookie(
      NextResponse.rewrite(new URL("/maintenance", req.nextUrl.origin), { request: { headers: requestHeaders } })
    );
  }

  // Markdown content negotiation (acceptmarkdown.com) — an agent sending
  // `Accept: text/markdown` for one of the paths this site has a markdown
  // representation for gets that content back at the same URL (no redirect,
  // no rewrite — see markdownResponseFor above for why). See
  // src/lib/markdown-response.ts for why every markdown response also
  // carries this same Vary value.
  const markdownEligible = isMarkdownEligible(pathname);
  if (markdownEligible && prefersMarkdown(req.headers.get("accept"))) {
    const mdResponse = await markdownResponseFor(req, pathname);
    if (mdResponse) {
      const wrapped = new NextResponse(mdResponse.body, { status: mdResponse.status, headers: mdResponse.headers });
      return withDeviceCookie(wrapped);
    }
  }
  // !!req.auth?.user, not !!req.auth — a known next-auth v5 beta issue
  // (GHSA-8fpg-xm3f-6cx3) means a config/provider error can make req.auth a
  // truthy error OBJECT with no .user, which would make every anonymous
  // request look logged-in under the old check. /admin and /recruiter stay
  // safe either way (they gate on isAdminAccount/role, which come out
  // undefined from an error object), but /app/* would fall through to
  // NextResponse.next() — only saved by the DB-verified check in
  // src/app/app/layout.tsx, not by this proxy file itself. This one check
  // closes the gap at the source regardless of the exact library version.
  const isLoggedIn = !!req.auth?.user;
  const accountType = (req.auth?.user as { accountType?: string } | undefined)?.accountType;
  const isAdminAccount = accountType === "admin";
  const role = (req.auth?.user as { role?: string } | undefined)?.role;

  const isAdminRoute = pathname.startsWith("/admin");
  const isAdminLoginRoute = pathname === "/admin/login";
  const isAppRoute = pathname.startsWith("/app");
  const isRecruiterInviteAcceptRoute = pathname.startsWith("/recruiter/team/accept/");
  const isRecruiterRoute =
    pathname.startsWith("/recruiter") &&
    !isRecruiterInviteAcceptRoute &&
    pathname !== "/recruiter/signup" &&
    pathname !== "/recruiter/login";

  function withDeviceCookie(response: NextResponse) {
    response.headers.set("Content-Security-Policy", cspHeader);
    // See the markdown-negotiation block above — this same helper wraps
    // both the markdown branch's response AND every normal HTML response
    // for a markdown-eligible path, so setting Vary here (rather than only
    // in the branch above) covers both variants a cache might see.
    if (markdownEligible) {
      response.headers.set("Vary", "Accept, Accept-Encoding");
    }
    if (!req.cookies.get(DEVICE_COOKIE)) {
      response.cookies.set(DEVICE_COOKIE, crypto.randomUUID(), {
        httpOnly: true,
        // Hardcoding `secure: true` silently breaks this cookie entirely on
        // local HTTP dev — browsers refuse to set a Secure cookie over plain
        // HTTP, so the device-id would never persist and every local login
        // would look like a "new device." Only require it on real HTTPS.
        secure: req.nextUrl.protocol === "https:",
        sameSite: "lax",
        maxAge: DEVICE_COOKIE_MAX_AGE,
        path: "/",
      });
    }
    return response;
  }

  if (isAdminLoginRoute) {
    // Already-logged-in admins shouldn't see the login form again — send them
    // straight in. Logged-in non-admins (regular customer sessions) get
    // bounced same as any other /admin/* hit.
    if (isLoggedIn && isAdminAccount) return withDeviceCookie(NextResponse.redirect(new URL("/admin", req.nextUrl.origin)));
    if (isLoggedIn && !isAdminAccount) return withDeviceCookie(NextResponse.redirect(new URL("/app/dashboard", req.nextUrl.origin)));
    // not logged in — let the admin login page render
    return withDeviceCookie(NextResponse.next({ request: { headers: requestHeaders } }));
  }

  if (isAppRoute && !isLoggedIn) {
    const loginUrl = new URL("/login", req.nextUrl.origin);
    // Include the search string, not just pathname — routes like the
    // Paystack callback page (/app/upgrade/callback?reference=...) depend
    // entirely on their query params, and dropping them here means a
    // session hiccup mid-payment silently loses the transaction reference.
    loginUrl.searchParams.set("callbackUrl", pathname + req.nextUrl.search);
    return withDeviceCookie(NextResponse.redirect(loginUrl));
  }

  if (isAppRoute && isLoggedIn && role === "RECRUITER") {
    // A recruiter account should only ever operate in the recruiter zone —
    // this was the missing half of the protection already built the other
    // way (blocking non-recruiters from /recruiter/*). Without this, a
    // recruiter could reach /app/settings and delete the underlying User
    // row entirely — since recruiter is a role on that same row, not a
    // separate account, that deletion took the recruiter identity down too.
    return withDeviceCookie(NextResponse.redirect(new URL("/recruiter/dashboard", req.nextUrl.origin)));
  }

  if (isAdminRoute && !isLoggedIn) {
    const loginUrl = new URL("/admin/login", req.nextUrl.origin);
    loginUrl.searchParams.set("callbackUrl", pathname + req.nextUrl.search);
    return withDeviceCookie(NextResponse.redirect(loginUrl));
  }

  if (isAdminRoute && isLoggedIn && !isAdminAccount) {
    return withDeviceCookie(NextResponse.redirect(new URL("/app/dashboard", req.nextUrl.origin)));
  }

  if (isRecruiterRoute && !isLoggedIn) {
    const loginUrl = new URL("/login", req.nextUrl.origin);
    loginUrl.searchParams.set("callbackUrl", pathname + req.nextUrl.search);
    return withDeviceCookie(NextResponse.redirect(loginUrl));
  }

  if (isRecruiterRoute && isLoggedIn && role !== "RECRUITER") {
    // Logged in, but not a recruiter account — bounce to their own dashboard
    // rather than a login page that wouldn't help them.
    return withDeviceCookie(NextResponse.redirect(new URL(isAdminAccount ? "/admin" : "/app/dashboard", req.nextUrl.origin)));
  }

  return withDeviceCookie(NextResponse.next({ request: { headers: requestHeaders } }));
});

// Widened from just /app, /admin, /recruiter to run on every real page —
// the device-id cookie needs to already exist by the time someone reaches
// /login, not just after they've logged in. Excludes static assets and API
// routes for performance; those don't need the cookie assigned on their own.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/).*)"],
};
