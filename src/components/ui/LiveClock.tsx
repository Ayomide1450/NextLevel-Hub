"use client";
import { useEffect, useState } from "react";

// Pinned to Africa/Lagos (WAT, UTC+1, no DST) — same reasoning as
// src/lib/format.ts's LAGOS_TZ: a Nigeria-first platform's "live" clock
// should read the same regardless of who's looking or where the server
// happens to render, not drift to the viewer's local timezone.
const LAGOS_TZ = "Africa/Lagos";

function formatLagosTime(date: Date): string {
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: LAGOS_TZ,
  }).format(date);
  return `LAGOS · ${time} WAT`;
}

/**
 * Replaces DeparturesBoard's old hardcoded "LAGOS · 14:32 WAT" — styled like
 * a live departures-board readout but never actually updating. `null` until
 * mount avoids a server/client render mismatch (the server has no reliable
 * "now" to hydrate against); the brief blank tick is preferable to a wrong
 * time flashing before the first client update.
 */
export default function LiveClock() {
  const [label, setLabel] = useState<string | null>(null);

  useEffect(() => {
    setLabel(formatLagosTime(new Date()));
    const interval = setInterval(() => setLabel(formatLagosTime(new Date())), 15000);
    return () => clearInterval(interval);
  }, []);

  return <>{label}</>;
}
