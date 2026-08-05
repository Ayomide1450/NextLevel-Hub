// Small formatting helpers shared across server + client components.
// All accept `Date | null` — some Opportunity categories (free training,
// leadership programs, etc.) genuinely have no deadline, and `new Date(null)`
// silently becomes epoch (Jan 1 1970) rather than throwing, which would have
// shown confidently wrong dates instead of an honest "No deadline" if these
// weren't explicitly null-checked.

export function daysUntil(date: Date | null): number | null {
  if (!date) return null;
  const ms = new Date(date).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / (1000 * 60 * 60 * 24)));
}

export function formatDeadline(date: Date | null): string {
  const d = daysUntil(date);
  if (d === null) return "No deadline";
  if (d === 0) return "Today";
  if (d === 1) return "1 day";
  return `${d} days`;
}

// Pinned to Africa/Lagos (WAT, UTC+1, no DST) rather than left to whatever
// timezone the server or the viewer's browser happens to be in — this is a
// Nigeria-first platform and every deadline/timestamp in it (set by Nigerian
// admins, shown to a global audience) should read the same regardless of who
// is looking or where the code happens to execute. Explicit and stable is
// safer here than relying on ambient locale, which for server components was
// silently rendering in UTC (Node's default), not Lagos time.
const LAGOS_TZ = "Africa/Lagos";

export function formatDate(date: Date | null): string {
  if (!date) return "No deadline";
  return new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: LAGOS_TZ });
}

/** Date + time, e.g. "Jul 26, 2026, 2:32 PM" — for admin logs/timestamps, always in Lagos time. */
export function formatDateTime(date: Date | string | null): string {
  if (!date) return "—";
  return new Date(date).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: LAGOS_TZ,
  });
}

/** Date only, e.g. "Jul 26, 2026" — for admin timestamps with no "No deadline" fallback semantics. */
export function formatDateOnly(date: Date | string | null): string {
  if (!date) return "—";
  return new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: LAGOS_TZ });
}

// Airport-style route code used by the ticket-stub UI, derived from country.
const COUNTRY_CODES: Record<string, string> = {
  "United Kingdom": "LON",
  Germany: "BER",
  "United States": "USA",
  Nigeria: "LOS",
  Ghana: "ACC",
  "Pan-Africa": "ACC",
  Remote: "RMT",
};

export function routeCode(country: string | null, remote: boolean): string {
  const dest = remote ? "RMT" : COUNTRY_CODES[country ?? ""] ?? "ANY";
  return `LOS → ${dest}`;
}

// Boarding-pass "REF:" code shown on both opportunity detail pages.
// Deliberately NOT `id.slice(0, 8).toUpperCase()` — most of the sample
// catalog uses human-readable slugs as their id ("commonwealth-scholarship",
// "daad-scholarship", "google-ux-internship", ...), so slicing the raw id
// rendered as a truncated, broken-looking word ("COMMONWE", "DAAD-SCH",
// "GOOGLE-U") instead of a code that reads as a real reference number.
// Hashing first guarantees a dense 8-character alphanumeric code regardless
// of what the underlying id looks like, and is deterministic — the same
// opportunity always gets the same code across page loads/renders.
export function refCode(id: string): string {
  let h1 = 0;
  let h2 = 0;
  for (let i = 0; i < id.length; i++) {
    const c = id.charCodeAt(i);
    h1 = (h1 * 31 + c) | 0;
    h2 = (h2 * 131 + c) | 0;
  }
  const code = (Math.abs(h1).toString(36) + Math.abs(h2).toString(36)).toUpperCase();
  return code.padEnd(8, "0").slice(0, 8);
}

// Deadline status used for the "Boarding / Final Call / Open" board labels.
export function deadlineStatus(date: Date | null): "boarding" | "final" | "open" | "none" {
  const d = daysUntil(date);
  if (d === null) return "none";
  if (d <= 5) return "final";
  if (d <= 14) return "boarding";
  return "open";
}
