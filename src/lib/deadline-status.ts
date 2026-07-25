/**
 * Shared deadline-urgency logic — was previously duplicated only in the
 * homepage's departures board. Extracted so any listing anywhere on the
 * site treats "3 days left" the same way visually, rather than each page
 * inventing its own thresholds.
 */
export function boardStatus(deadline: Date | null): "boarding" | "open" | "final" {
  if (!deadline) return "open";
  const daysLeft = Math.ceil((deadline.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  if (daysLeft <= 7) return "final";
  if (daysLeft <= 30) return "boarding";
  return "open";
}

export function closesLabel(deadline: Date | null): string {
  if (!deadline) return "Open";
  const daysLeft = Math.ceil((deadline.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  return daysLeft <= 0 ? "Today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"}`;
}
