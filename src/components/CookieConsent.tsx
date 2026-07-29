"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { getStoredConsent, setStoredConsent } from "@/lib/cookie-consent";

// Analytics (PostHog) and error-triggered session replay both stay fully
// inactive — no requests, no cookies set — until "Accept" is clicked here.
// See src/lib/cookie-consent.ts, instrumentation-client.ts, and
// SessionReplayRecorder.tsx for where that's actually enforced.
export default function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!getStoredConsent()) setVisible(true);
  }, []);

  function accept() {
    setStoredConsent("accepted");
    setVisible(false);
  }

  function reject() {
    setStoredConsent("rejected");
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div className="fixed bottom-0 inset-x-0 z-[110] bg-ink text-white p-4 flex flex-col sm:flex-row items-center gap-3 justify-between">
      <p className="text-xs text-white/70 max-w-2xl">
        We use essential cookies to keep you logged in and recognize your device. We&apos;d also like your permission
        for analytics and error-diagnostic session recording (only captured when something actually goes wrong) to
        help us improve the site — entirely optional.{" "}
        <Link href="/cookies" className="underline font-semibold text-white">Learn more</Link>
      </p>
      <div className="flex items-center gap-2 shrink-0">
        <button onClick={reject} className="text-white/70 hover:text-white text-xs font-semibold px-4 py-2 rounded-lg whitespace-nowrap">
          Reject non-essential
        </button>
        <button onClick={accept} className="bg-gold text-ink text-xs font-semibold px-4 py-2 rounded-lg whitespace-nowrap">
          Accept
        </button>
      </div>
    </div>
  );
}
