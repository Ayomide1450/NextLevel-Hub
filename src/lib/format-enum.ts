// Generic SCREAMING_SNAKE_CASE -> "Title Case" fallback formatter, for the
// (hopefully shrinking) set of raw enum values shown to a user that don't
// have a dedicated, curated label map of their own (e.g. Offer.status:
// PENDING/ACCEPTED/DECLINED). Prefer a real label map over this wherever one
// exists — this exists specifically to replace "ACCEPTED" with "Accepted",
// not to be the primary way every enum reaches the screen.
export function titleCase(value: string): string {
  return value
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}
