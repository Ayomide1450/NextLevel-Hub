"use client";
import { useEffect } from "react";
import Link from "next/link";
import { LayoutDashboard, AlertTriangle } from "lucide-react";
import * as Sentry from "@sentry/nextjs";

// Same mechanism as the root src/app/error.tsx (Next.js error boundary
// convention), just with admin-appropriate recovery links — the root one's
// "Go home"/"Contact support" point at the public marketing site, which
// isn't useful mid-task in the admin panel. This overrides the root
// error.tsx for anything under /admin/*; without it, an admin hitting a
// crash would land on a page suggesting they go to the public homepage.
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
    fetch("/api/log-client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: error.message, digest: error.digest, stack: error.stack, url: window.location.href }),
    }).catch(() => {});
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="max-w-[440px] text-center">
        <div className="w-14 h-14 rounded-2xl bg-coral/10 flex items-center justify-center mx-auto mb-6">
          <AlertTriangle size={24} className="text-coral" />
        </div>
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-coral mb-2">Error</div>
        <h1 className="font-display text-[24px] text-ink font-semibold mb-2">Something went wrong</h1>
        <p className="text-ink/65 text-[15px] mb-8">
          This wasn&apos;t caused by anything you did. It&apos;s been logged — try again, or head back to the dashboard.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <button onClick={reset} className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl">Try again</button>
          <Link href="/admin" className="border-[1.5px] border-line-2 text-ink font-semibold text-sm px-6 py-3 rounded-xl inline-flex items-center justify-center gap-2">
            <LayoutDashboard size={14} /> Admin Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
