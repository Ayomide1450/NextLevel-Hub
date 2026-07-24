"use client";
import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";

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
      <body style={{ margin: 0, fontFamily: "-apple-system, sans-serif", background: "#FAFAF8" }}>
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ maxWidth: 440, textAlign: "center" }}>
            <h1 style={{ fontSize: 24, fontWeight: 600, color: "#12203B", marginBottom: 8 }}>Something went wrong</h1>
            <p style={{ color: "#6b6b66", fontSize: 15, marginBottom: 24 }}>
              A serious error occurred loading the page. Please try again.
            </p>
            <button
              onClick={reset}
              style={{ background: "#F0A202", color: "#12203B", fontWeight: 600, fontSize: 14, padding: "12px 24px", borderRadius: 12, border: "none", cursor: "pointer" }}
            >
              Try again
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
