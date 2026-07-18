"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";

/**
 * Polls the public status endpoint every 60s and shows a banner ONLY when
 * something is actually degraded — silent and invisible the rest of the
 * time. Deliberately a separate, slower poll than OfflineBanner (which
 * reacts instantly to the browser's own connectivity, not the backend).
 */
export default function SystemStatusBanner() {
  const [degraded, setDegraded] = useState(false);

  useEffect(() => {
    async function check() {
      try {
        const res = await fetch("/api/status");
        const data = await res.json();
        setDegraded(data.overall !== "operational");
      } catch {
        // If the status check itself fails, don't assume the worst and
        // alarm every visitor — stay silent rather than false-alarm.
      }
    }
    check();
    const interval = setInterval(check, 60000);
    return () => clearInterval(interval);
  }, []);

  if (!degraded) return null;

  return (
    <div className="bg-gold/15 text-ink text-sm py-2.5 px-4 flex items-center justify-center gap-2 text-center">
      <AlertTriangle size={14} className="text-gold-deep shrink-0" />
      Some features may be temporarily unavailable.{" "}
      <Link href="/status" className="font-semibold underline">Check system status →</Link>
    </div>
  );
}
