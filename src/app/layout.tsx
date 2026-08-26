import { headers } from "next/headers";
import "@/styles/globals.css";
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/600.css";
import "@fontsource/space-grotesk/700.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import SessionProviderWrapper from "@/components/SessionProviderWrapper";
import { NonceProvider } from "@/components/NonceProvider";
import SkipToContent from "@/components/SkipToContent";
import HelpWidget from "@/components/HelpWidget";
import OfflineBanner from "@/components/OfflineBanner";
import { Suspense } from "react";
import PostHogPageView from "@/components/PostHogPageView";
import GoogleAnalytics from "@/components/GoogleAnalytics";
import SystemStatusBanner from "@/components/SystemStatusBanner";
import CookieConsent from "@/components/CookieConsent";
import ErrorBoundary from "@/components/ErrorBoundary";
import SessionReplayRecorder from "@/components/SessionReplayRecorder";

// Self-hosted via @fontsource instead of next/font/google. Same three fonts
// (Space Grotesk, Inter, IBM Plex Mono) as before, but the actual font files
// now ship as static assets inside node_modules via npm — downloaded once via
// npm (which reaches the npm registry fine), not fetched live from
// fonts.googleapis.com on every dev/build (which was timing out repeatedly).
// The --font-* custom properties themselves now live in globals.css's :root
// instead of an inline style={{}} here — see that file's comment.

export const metadata = {
  metadataBase: new URL("https://www.nextlevelhub.xyz"),
  title: "NextLevel Hub — Board your next opportunity",
  description: "Discover, prepare for, and win the scholarship, job, grant or fellowship that moves you forward.",
  // RSS autodiscovery — the mechanism that lets Google (and any reader) find
  // /feed.xml without being told the URL directly, which is what makes this
  // site eligible to show a "Follow" option in Search/Discover and be added
  // as a Preferred Source. See src/app/feed.xml/route.ts for the feed itself.
  alternates: {
    types: {
      "application/rss+xml": [{ url: "/feed.xml", title: "NextLevel Hub — Latest Opportunities" }],
    },
  },
  openGraph: {
    title: "NextLevel Hub — Board your next opportunity",
    description: "Discover, prepare for, and win the scholarship, job, grant or fellowship that moves you forward.",
    url: "https://www.nextlevelhub.xyz",
    siteName: "NextLevel Hub",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "NextLevel Hub — Board your next opportunity",
    description: "Discover, prepare for, and win the scholarship, job, grant or fellowship that moves you forward.",
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading headers() here is what it takes — this is unused beyond that,
  // but Next.js treats any read of a per-request API (headers/cookies) as a
  // signal that the whole route tree can't be statically cached. Without
  // it, pages like the homepage got fully cached (Vercel served an
  // identical HTML snapshot to every visitor, x-vercel-cache: HIT), while
  // middleware's CSP header carries a FRESH nonce on every single request —
  // the cached page's inline scripts could never match that nonce, so the
  // browser blocked all of them under CSP and React never hydrated: a blank
  // white screen for every real visitor. Nonce-based CSP and full-page
  // caching are fundamentally incompatible; this line is what forces every
  // page to render (and get its own consistent nonce) per-request instead.
  //
  // THIS IS THE PERMANENT FIX, not a stopgap — confirmed by checking every
  // route in `npm run build`'s output: every real HTML page is now marked ƒ
  // (dynamic); only non-HTML metadata files (icon.png, robots.txt,
  // sitemap.xml, opengraph-image) stay ○ (static), which is fine — they
  // carry no scripts and were never part of this problem. There is no
  // version of nonce-based CSP that also allows full-page HTML caching:
  // every App Router page hydrates via Next's own inline bootstrap script
  // (`self.__next_f.push(...)`), which needs a nonce that's only knowable
  // at request time. This is Next.js's own documented pattern, not a
  // workaround: https://nextjs.org/docs/app/building-your-application/configuring/content-security-policy
  //
  // This does NOT mean caching disappeared — it moved to the right layer.
  // Full-page HTML caching was serving every visitor byte-identical,
  // build-time-stale data anyway (the homepage's "live" opportunities were
  // frozen at build time, not actually live). The real caching now happens
  // where the expensive work is — src/lib/cache.ts's Redis-backed
  // getOrSetCache (5-10 min TTLs on the Prisma queries themselves) — so a
  // dynamic page render still doesn't mean a database hit on every request,
  // it just means genuinely fresh data instead of a stale snapshot.
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="en">
      <body className="font-body bg-paper text-ink antialiased">
        <NonceProvider nonce={nonce}>
          <SkipToContent />
          <Suspense fallback={null}>
            <PostHogPageView />
            <GoogleAnalytics />
          </Suspense>
          <SessionReplayRecorder />
          <SessionProviderWrapper>
            <SystemStatusBanner />
            {children}
            <ErrorBoundary fallbackTitle="Chat support is temporarily unavailable.">
              <HelpWidget />
            </ErrorBoundary>
            <OfflineBanner />
            <CookieConsent />
          </SessionProviderWrapper>
        </NonceProvider>
      </body>
    </html>
  );
}
