"use client";
import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";
// This replaces the root layout entirely (see comment below), so it never
// goes through layout.tsx's own "@/styles/globals.css" import — imported
// directly here instead. Previously used raw style={{}} attributes with the
// same static values Tailwind classes below now express, because this file
// couldn't otherwise be sure any stylesheet was loaded; importing globals.css
// directly removes that assumption and lets style-src drop 'unsafe-inline'.
import "@/styles/globals.css";

// Next.js convention: catches a crash in the ROOT layout itself (rare —
// error.tsx handles everything else). Because this replaces the root layout
// entirely when active, it MUST render its own <html>/<body> — there's no
// other layout left to provide them.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
    fetch("/api/log-client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: error.message, digest: error.digest, stack: error.stack, url: typeof window !== "undefined" ? window.location.href : "" }),
    }).catch(() => {});
  }, [error]);

  return (
    <html lang="en">
      <body className="m-0 [font-family:-apple-system,sans-serif] bg-paper">
        <div className="min-h-screen flex items-center justify-center p-4">
          <div className="max-w-[440px] text-center">
            <h1 className="text-2xl font-semibold text-ink mb-2">Something went wrong</h1>
            <p className="text-[#6b6b66] text-[15px] mb-6">
              A serious error occurred loading the page. Please try again.
            </p>
            <button
              onClick={reset}
              className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl border-none cursor-pointer"
            >
              Try again
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
