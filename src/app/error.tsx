"use client";
import { useEffect } from "react";
import Link from "next/link";
import { GraduationCap, AlertTriangle } from "lucide-react";
import * as Sentry from "@sentry/nextjs";

// Next.js convention: automatically wraps every route below the root layout
// as an error boundary. MUST be a Client Component ("use client") and MUST
// accept exactly these two props — Next.js renders this in place of the
// crashed subtree, not the whole page, so the rest of the chrome (if any)
// outside this boundary keeps working.
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
    // Send this to the same error log the admin Health page reads, so a
    // crash a real visitor hits actually shows up somewhere, not just their
    // own browser console.
    fetch("/api/log-client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: error.message, digest: error.digest, stack: error.stack, url: window.location.href }),
    }).catch(() => {});
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-paper px-4">
      <div className="max-w-[440px] text-center">
        <div className="w-14 h-14 rounded-2xl bg-coral/10 flex items-center justify-center mx-auto mb-6">
          <AlertTriangle size={24} className="text-coral" />
        </div>
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-coral mb-2">Error 500</div>
        <h1 className="font-display text-[28px] text-ink font-semibold mb-2">Something went wrong on our end</h1>
        <p className="text-ink/65 text-[15px] mb-8">
          This wasn&apos;t caused by anything you did. Our team has been notified — try again, or head back home.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <button onClick={reset} className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl">Try again</button>
          <Link href="/" className="border-[1.5px] border-line-2 text-ink font-semibold text-sm px-6 py-3 rounded-xl inline-flex items-center justify-center gap-2">
            <GraduationCap size={14} /> Go home
          </Link>
          <Link href="/contact" className="border-[1.5px] border-line-2 text-ink font-semibold text-sm px-6 py-3 rounded-xl">Contact support</Link>
        </div>
      </div>
    </div>
  );
}
