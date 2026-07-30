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
import HelpWidget from "@/components/HelpWidget";
import OfflineBanner from "@/components/OfflineBanner";
import { Suspense } from "react";
import PostHogPageView from "@/components/PostHogPageView";
import SystemStatusBanner from "@/components/SystemStatusBanner";
import CookieConsent from "@/components/CookieConsent";
import ErrorBoundary from "@/components/ErrorBoundary";
import SessionReplayRecorder from "@/components/SessionReplayRecorder";

// Self-hosted via @fontsource instead of next/font/google. Same three fonts
// (Space Grotesk, Inter, IBM Plex Mono) as before, but the actual font files
// now ship as static assets inside node_modules via npm — downloaded once via
// npm (which reaches the npm registry fine), not fetched live from
// fonts.googleapis.com on every dev/build (which was timing out repeatedly).
const fontStyle = {
  "--font-display": "'Space Grotesk', -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
  "--font-body": "'Inter', -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
  "--font-mono": "'IBM Plex Mono', 'SF Mono', Consolas, monospace",
} as React.CSSProperties;

export const metadata = {
  metadataBase: new URL("https://www.nextlevelhub.xyz"),
  title: "NextLevel Hub — Board your next opportunity",
  description: "Discover, prepare for, and win the scholarship, job, grant or fellowship that moves you forward.",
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
  await headers();

  return (
    <html lang="en" style={fontStyle}>
      <body className="font-body bg-paper text-ink antialiased">
        <Suspense fallback={null}>
          <PostHogPageView />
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
      </body>
    </html>
  );
}
