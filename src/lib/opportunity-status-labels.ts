// Opportunity.status is a plain string column (see prisma/schema.prisma),
// not a Prisma enum — so nothing stops a raw value like "PENDING" or
// "AI_DRAFT" from leaking straight into recruiter/admin-facing copy. This is
// the one place that maps every value actually written anywhere in the app
// (recruiter opportunities API, admin crawl/suggestion pipelines) to a
// display label, so a status badge never regresses to showing the raw enum.
export const OPPORTUNITY_STATUS_LABELS: Record<string, string> = {
  PENDING: "In review",
  PUBLISHED: "Published",
  REJECTED: "Rejected",
  DELETED: "Deleted",
  AI_DRAFT: "AI draft",
  // Admin-only deletion-approval-chain statuses (see the STAFF -> MANAGER ->
  // MASTER flow in src/app/admin/(dashboard)/deletion-requests) — short
  // badge-length labels for places like the opportunities table; the
  // deletion-requests page itself uses richer, situation-specific copy
  // ("Needs a Manager to recommend") instead of these.
  PENDING_DELETION: "Pending deletion",
  RECOMMENDED_DELETION: "Deletion recommended",
};

export function opportunityStatusLabel(status: string): string {
  return OPPORTUNITY_STATUS_LABELS[status] ?? status;
}
