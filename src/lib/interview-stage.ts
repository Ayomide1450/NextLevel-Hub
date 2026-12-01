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
  // The hint deliberately says "sent", not "completed": the stage can be set
  // by hand without a CandidateAssessment existing at all, so anything
  // stronger would be a claim the data doesn't support. See the stage →
  // artifact map in INTERVIEW-PHASE-2-PLAN.md.
  { value: "ASSESSMENT", label: "Assessment", hint: "Sent a timed test or a take-home." },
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

// --- Which moves are actually offered ---
//
// "AI interview" is where every candidate starts and is the only stage that
// describes something the candidate DID rather than a decision the company
// made. Once they've sat it, offering it again is nonsense: it invites a
// recruiter to mark a finished interview as not-yet-done, and there is no
// mechanism behind the option — picking it wouldn't re-run anything or
// re-invite anybody. It was in the dropdown purely because the list was
// rendered unfiltered.
//
// Everything else stays freely reachable in both directions on purpose.
// Real hiring is not a ratchet: a candidate gets moved to Assessment, the
// take-home is cancelled, they go back to Shortlisted; someone is rejected
// by mistake and has to be put back. Blocking backward moves would just
// mean recruiters working around the tool. The one thing worth preventing is
// the move that can't mean anything.
const UNREACHABLE_ONCE_INTERVIEWED: InterviewStage[] = ["INTERVIEW"];

/**
 * The stages a recruiter may move this candidate to, given where they are
 * now. `interviewed` is whether the AI interview has actually been sat
 * (session COMPLETED) — not merely whether an invite exists.
 *
 * Always includes the candidate's current stage, so a dropdown bound to it
 * can render its own value; filtering that out would leave the control
 * showing something the candidate isn't.
 */
export function allowedStageTransitions(
  currentStage: string,
  interviewed: boolean
): InterviewStage[] {
  return INTERVIEW_STAGES.map((s) => s.value).filter(
    (stage) =>
      stage === currentStage || !(interviewed && UNREACHABLE_ONCE_INTERVIEWED.includes(stage))
  );
}

export function canMoveToStage(
  currentStage: string,
  nextStage: string,
  interviewed: boolean
): boolean {
  if (!isInterviewStage(nextStage)) return false;
  if (nextStage === currentStage) return true;
  return allowedStageTransitions(currentStage, interviewed).includes(nextStage);
}
