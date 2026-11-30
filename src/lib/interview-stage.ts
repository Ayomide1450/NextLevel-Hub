// Where a company-referred interview candidate sits in the hiring company's
// own process, after the AI interview has produced a report.
//
// These candidates have NO Application row — they were sourced off-platform
// (LinkedIn etc.) and referred here purely to be interviewed, which is the
// entire premise of InterviewInvite. So the recruiter-pipeline statuses on
// Application were unavailable to them, and the invite list dead-ended at
// "Complete, score 72" with nowhere to record a decision.
//
// The vocabulary is a deliberate SUBSET of ApplicationStatus (see
// PIPELINE_COLUMNS in the applicants pipeline) so a recruiter reads the same
// words in both places — but it is NOT that enum. The excluded values are
// excluded on purpose: INTERESTED/PREPARING/APPLIED are self-tracked
// pre-application states a sourced candidate never passes through, and
// UNDER_REVIEW/SCREENING sit *before* an interview that has already happened.
//
// Zero Next/Prisma imports, so this is importable from both client components
// and plain-Node tests — same constraint as admin-roles.ts and pipeline.ts.

export const INTERVIEW_STAGES = [
  {
    value: "INTERVIEW",
    label: "AI interview",
    hint: "Where every candidate starts — the AI interview itself.",
  },
  { value: "SHORTLISTED", label: "Shortlisted", hint: "Worth a closer look." },
  { value: "ASSESSMENT", label: "Assessment", hint: "Sent a take-home or test." },
  { value: "FINAL_INTERVIEW", label: "Final interview", hint: "Talking to your team directly." },
  { value: "REFERENCE_CHECK", label: "Reference check", hint: "Checking references." },
  { value: "OFFER", label: "Offer", hint: "Offer extended." },
  { value: "ACCEPTED", label: "Hired", hint: "Offer accepted." },
  { value: "REJECTED", label: "Rejected", hint: "Not moving forward." },
] as const;

export type InterviewStage = (typeof INTERVIEW_STAGES)[number]["value"];

export const DEFAULT_INTERVIEW_STAGE: InterviewStage = "INTERVIEW";

const STAGE_VALUES = new Set<string>(INTERVIEW_STAGES.map((s) => s.value));

export function isInterviewStage(value: unknown): value is InterviewStage {
  return typeof value === "string" && STAGE_VALUES.has(value);
}

const STAGE_LABELS: Record<string, string> = Object.fromEntries(
  INTERVIEW_STAGES.map((s) => [s.value, s.label])
);

/**
 * Falls back to the raw value rather than throwing, so a stage written by a
 * newer deploy (or removed from the list above) never renders as a blank —
 * same forgiving contract as pipelineStatusLabel.
 */
export function interviewStageLabel(stage: string): string {
  return STAGE_LABELS[stage] ?? stage;
}

/** Terminal stages — the candidate is out of the running or already hired. */
export function isClosedStage(stage: string): boolean {
  return stage === "REJECTED" || stage === "ACCEPTED";
}
