// Shared between the applicant list page (server-side status filter dropdown)
// and KanbanBoard (column grouping) — kept in one place so filtering by
// "Applied" in the list view and the Kanban "Applied" column always agree on
// which raw ApplicationStatus values that covers. INTERESTED/PREPARING are
// self-tracked-application stages that can still show up on an INTERNAL
// opportunity (a candidate saved/tracked it before formally applying), so
// they're grouped into "Applied" rather than hidden.
export const PIPELINE_COLUMNS = [
  { key: "APPLIED", label: "Applied", statuses: ["INTERESTED", "PREPARING", "APPLIED"], dropStatus: "APPLIED" },
  { key: "UNDER_REVIEW", label: "Under Review", statuses: ["UNDER_REVIEW"], dropStatus: "UNDER_REVIEW" },
  { key: "SHORTLISTED", label: "Shortlisted", statuses: ["SHORTLISTED"], dropStatus: "SHORTLISTED" },
  { key: "SCREENING", label: "Screening", statuses: ["SCREENING"], dropStatus: "SCREENING" },
  { key: "ASSESSMENT", label: "Assessment", statuses: ["ASSESSMENT"], dropStatus: "ASSESSMENT" },
  { key: "INTERVIEW", label: "Interview", statuses: ["INTERVIEW"], dropStatus: "INTERVIEW" },
  { key: "FINAL_INTERVIEW", label: "Final Interview", statuses: ["FINAL_INTERVIEW"], dropStatus: "FINAL_INTERVIEW" },
  { key: "REFERENCE_CHECK", label: "Reference Check", statuses: ["REFERENCE_CHECK"], dropStatus: "REFERENCE_CHECK" },
  { key: "OFFER", label: "Offer", statuses: ["OFFER"], dropStatus: "OFFER" },
  { key: "ACCEPTED", label: "Accepted", statuses: ["ACCEPTED"], dropStatus: "ACCEPTED" },
  { key: "REJECTED", label: "Rejected", statuses: ["REJECTED"], dropStatus: "REJECTED" },
] as const;

export type PipelineColumnKey = (typeof PIPELINE_COLUMNS)[number]["key"];
