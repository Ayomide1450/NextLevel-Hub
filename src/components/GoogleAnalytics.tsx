"use client";
import { useEffect, useState } from "react";
import Script from "next/script";
import { usePathname, useSearchParams } from "next/navigation";
import { useNonce } from "@/components/NonceProvider";
import { getStoredConsent, CONSENT_CHANGED_EVENT, type ConsentValue } from "@/lib/cookie-consent";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

// Zero-effect until NEXT_PUBLIC_GA_MEASUREMENT_ID is actually set (no key,
// no signup — same "add a key, get the feature" pattern as src/lib/ai.ts's
// provider fallback) AND the user has accepted the cookie banner — same
// gate PostHog/session-replay already enforce (src/lib/cookie-consent.ts).
// Loading gtag.js unconditionally before consent would set GA's own
// cookies (_ga/_ga_*) the moment the page loads, directly contradicting
// what the banner tells the user ("entirely optional").
export default function GoogleAnalytics() {
  const measurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  const nonce = useNonce();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [consent, setConsent] = useState<ConsentValue>(null);

  useEffect(() => {
    setConsent(getStoredConsent());
    function onChange(e: Event) {
      setConsent((e as CustomEvent<ConsentValue>).detail);
    }
    window.addEventListener(CONSENT_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(CONSENT_CHANGED_EVENT, onChange);
  }, []);

  // Fires on every client-side navigation once gtag is loaded — App Router
  // doesn't emit a traditional page-load event, same reason
  // PostHogPageView.tsx exists for PostHog's own pageview tracking.
  useEffect(() => {
    if (!measurementId || consent !== "accepted" || !window.gtag) return;
    let url = pathname;
    if (searchParams.toString()) url += `?${searchParams.toString()}`;
    window.gtag("event", "page_view", { page_path: url });
  }, [pathname, searchParams, measurementId, consent]);

  if (!measurementId || consent !== "accepted") return null;

  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`} strategy="afterInteractive" nonce={nonce} />
      <Script id="ga4-init" strategy="afterInteractive" nonce={nonce}>
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${measurementId}', { send_page_view: false });
        `}
      </Script>
    </>
  );
}
