// Small formatting helpers shared across server + client components.

export function daysUntil(date: Date): number {
  const ms = new Date(date).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / (1000 * 60 * 60 * 24)));
}

export function formatDeadline(date: Date): string {
  const d = daysUntil(date);
  if (d === 0) return "Today";
  if (d === 1) return "1 day";
  return `${d} days`;
}

export function formatDate(date: Date): string {
  return new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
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

// Deadline status used for the "Boarding / Final Call / Open" board labels.
export function deadlineStatus(date: Date): "boarding" | "final" | "open" {
  const d = daysUntil(date);
  if (d <= 5) return "final";
  if (d <= 14) return "boarding";
  return "open";
}
