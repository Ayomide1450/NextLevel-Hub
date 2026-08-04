// Candidate-facing status grouping — deliberately coarser than the
// recruiter-side src/app/recruiter/(dashboard)/applicants/[opportunityId]/pipeline.ts's
// 11-column PIPELINE_COLUMNS. That file manages many candidates for one
// job; this page is the mirror image — one candidate's many jobs — and
// candidate-facing job trackers (Huntr, Teal, etc.) consistently use ~4-6
// broad stages rather than a granular recruiter pipeline. The schema's own
// ApplicationStatus comment confirms UNDER_REVIEW/SHORTLISTED/SCREENING/
// FINAL_INTERVIEW/REFERENCE_CHECK are recruiter-pipeline-only stages a
// self-tracked external application never enters — they're folded here
// into groups that already have other members rather than given their own
// column, so nothing a candidate sees is pipeline jargon written for
// recruiters. Every raw ApplicationStatus value is covered by exactly one
// group so nothing silently vanishes from the board.
export const APPLICATION_GROUPS = [
  { key: "SAVED", label: "Saved", statuses: ["INTERESTED", "PREPARING"] },
  { key: "APPLIED", label: "Applied", statuses: ["APPLIED", "UNDER_REVIEW", "SHORTLISTED", "SCREENING"] },
  { key: "INTERVIEWING", label: "Interviewing", statuses: ["ASSESSMENT", "INTERVIEW", "FINAL_INTERVIEW", "REFERENCE_CHECK"] },
  { key: "OFFER", label: "Offer", statuses: ["OFFER"] },
  { key: "ACCEPTED", label: "Accepted", statuses: ["ACCEPTED"] },
  { key: "REJECTED", label: "Rejected", statuses: ["REJECTED"] },
] as const;

export type ApplicationGroupKey = (typeof APPLICATION_GROUPS)[number]["key"];

// Reverse lookup (raw status -> group), derived rather than hand-duplicated
// so it can never drift out of sync with APPLICATION_GROUPS above. Used both
// to build the Prisma `where` clause for a group filter and to bucket an
// already-fetched page of applications client-side (ApplicationBoard).
export const STATUS_GROUP_FOR: Record<string, ApplicationGroupKey> = Object.fromEntries(
  APPLICATION_GROUPS.flatMap((g) => g.statuses.map((s) => [s, g.key]))
);
