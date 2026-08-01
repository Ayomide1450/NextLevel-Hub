const CURRENCY_SYMBOLS: Record<string, string> = { USD: "$", NGN: "₦", GBP: "£", EUR: "€", CAD: "C$" };
const PERIOD_LABELS: Record<string, string> = { YEAR: "year", MONTH: "month", HOUR: "hour", PROJECT: "project" };

/**
 * Formats a structured salary range for display, e.g. "$50,000–$70,000/year"
 * or "₦300,000+/month". Returns null when neither bound is set, so callers
 * can fall back to the free-text `funding` field.
 */
export function formatSalaryRange(o: {
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string | null;
  salaryPeriod?: string | null;
}): string | null {
  if (o.salaryMin == null && o.salaryMax == null) return null;

  const symbol = o.salaryCurrency ? CURRENCY_SYMBOLS[o.salaryCurrency] ?? `${o.salaryCurrency} ` : "$";
  const period = o.salaryPeriod ? `/${PERIOD_LABELS[o.salaryPeriod] ?? o.salaryPeriod.toLowerCase()}` : "";
  const fmt = (n: number) => n.toLocaleString("en-US");

  if (o.salaryMin != null && o.salaryMax != null && o.salaryMin !== o.salaryMax) {
    return `${symbol}${fmt(o.salaryMin)}–${symbol}${fmt(o.salaryMax)}${period}`;
  }
  return `${symbol}${fmt((o.salaryMin ?? o.salaryMax) as number)}${period}`;
}
