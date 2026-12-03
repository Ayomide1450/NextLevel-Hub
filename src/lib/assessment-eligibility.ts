/**
 * Who may be sent a role assessment.
 *
 * **The rule.** The assessment is the stage AFTER the AI interview, so a
 * candidate picked from the interview list must have actually completed
 * theirs. Previously the send modal listed every non-deleted invite, which
 * meant a recruiter could assess somebody who had never turned up, had
 * started and abandoned the interview, had let it expire, or whose invite the
 * recruiter had themselves revoked. All four produce the same bad outcome: a
 * stranger receives a timed test for a role nobody has screened them for,
 * and the recruiter gets a score with no interview beside it.
 *
 * **The exemption that has to exist.** An applicant to one of the company's
 * own postings reaches the assessment stage WITHOUT an interview, by design —
 * see applicant-assessment-invite.ts, whose shim invite starts at stage
 * ASSESSMENT precisely because "this candidate reached us by applying, not by
 * being invited to interview". Those invites carry an `applicationId`. A rule
 * that ignored them would delete the entire applicants-to-assessment path,
 * which exists to close a real gap.
 *
 * So: `applicationId` set means no interview was ever expected and the
 * candidate is eligible. Everything else has to have finished the interview
 * it was invited to.
 *
 * **Framework-free** — no Prisma, no Next — so the send route, the picker UI
 * and a plain-Node test all read the same rule rather than three copies of
 * it. Same constraint as assessment-roles.ts and interview-stage.ts.
 */

export type AssessmentEligibility =
  | { eligible: true }
  | { eligible: false; reason: AssessmentIneligibility };

export type AssessmentIneligibility =
  | "INTERVIEW_NOT_COMPLETED"
  | "INTERVIEW_REVOKED"
  | "ALREADY_DECIDED";

/** The minimum an invite has to tell us. */
export type EligibilityInput = {
  /** InterviewInvite.status — "PENDING" | "STARTED" | "COMPLETED" | "EXPIRED" | "REVOKED". */
  status: string;
  /** InterviewInvite.stage. */
  stage: string;
  /** Set when this invite stands in for an on-platform job applicant. */
  applicationId?: string | null;
};

/**
 * Terminal stages. A rejected candidate must not be sent a test — the
 * decision is already made, and a timed assessment arriving after a
 * rejection is the single worst email this product could send.
 */
const DECIDED_STAGES = ["REJECTED", "ACCEPTED"];

export function checkAssessmentEligibility(invite: EligibilityInput): AssessmentEligibility {
  if (DECIDED_STAGES.includes(invite.stage)) {
    return { eligible: false, reason: "ALREADY_DECIDED" };
  }

  // No interview was ever expected of this person — they applied.
  if (invite.applicationId) return { eligible: true };

  if (invite.status === "REVOKED") return { eligible: false, reason: "INTERVIEW_REVOKED" };
  if (invite.status !== "COMPLETED") return { eligible: false, reason: "INTERVIEW_NOT_COMPLETED" };

  return { eligible: true };
}

export function isEligibleForAssessment(invite: EligibilityInput): boolean {
  return checkAssessmentEligibility(invite).eligible;
}

/**
 * Recruiter-facing copy. Each one names the next action, because "not
 * eligible" on its own just sends the recruiter looking for a bug.
 */
export const INELIGIBILITY_MESSAGES: Record<AssessmentIneligibility, string> = {
  INTERVIEW_NOT_COMPLETED:
    "Hasn't completed their AI interview yet, so there's nothing to assess them against. Send them a reminder, or close them out if the window has passed.",
  INTERVIEW_REVOKED:
    "You revoked this candidate's interview invite, so they never got to complete it. Invite them again first if you want to assess them.",
  ALREADY_DECIDED:
    "You've already made a decision about this candidate, so a timed test shouldn't be sent to them now.",
};

/** Short label for the picker, where the full sentence won't fit. */
export const INELIGIBILITY_LABELS: Record<AssessmentIneligibility, string> = {
  INTERVIEW_NOT_COMPLETED: "Interview not completed",
  INTERVIEW_REVOKED: "Interview revoked",
  ALREADY_DECIDED: "Already decided",
};
