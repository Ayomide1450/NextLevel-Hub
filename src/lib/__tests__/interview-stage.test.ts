import { describe, it, expect } from "vitest";
import {
  INTERVIEW_STAGES,
  DEFAULT_INTERVIEW_STAGE,
  isInterviewStage,
  interviewStageLabel,
  isClosedStage,
  allowedStageTransitions,
  canMoveToStage,
} from "@/lib/interview-stage";

// interview-stage.ts has zero Next/Prisma imports (see its own file), so it's
// safe to import directly under plain-Node Vitest, same as pipeline.ts.
describe("interview stages", () => {
  it("labels every stage it offers", () => {
    for (const stage of INTERVIEW_STAGES) {
      expect(interviewStageLabel(stage.value)).toBe(stage.label);
    }
  });

  it("defaults to the stage every candidate starts at", () => {
    expect(DEFAULT_INTERVIEW_STAGE).toBe("INTERVIEW");
    expect(isInterviewStage(DEFAULT_INTERVIEW_STAGE)).toBe(true);
  });

  it("accepts only its own vocabulary — this is what the API validates against", () => {
    expect(isInterviewStage("REJECTED")).toBe(true);
    expect(isInterviewStage("OFFER")).toBe(true);
    // Deliberately NOT offerable here: pre-application states a sourced
    // candidate never passes through, and pre-interview review stages for an
    // interview that already happened. See the module's own comment.
    expect(isInterviewStage("INTERESTED")).toBe(false);
    expect(isInterviewStage("PREPARING")).toBe(false);
    expect(isInterviewStage("APPLIED")).toBe(false);
    expect(isInterviewStage("UNDER_REVIEW")).toBe(false);
    expect(isInterviewStage("SCREENING")).toBe(false);
  });

  it("rejects non-string and unknown input rather than throwing", () => {
    expect(isInterviewStage(undefined)).toBe(false);
    expect(isInterviewStage(null)).toBe(false);
    expect(isInterviewStage(7)).toBe(false);
    expect(isInterviewStage("")).toBe(false);
    expect(isInterviewStage("DROP TABLE")).toBe(false);
  });

  it("falls back to the raw value for an unmapped stage instead of rendering blank", () => {
    expect(interviewStageLabel("SOMETHING_NEW")).toBe("SOMETHING_NEW");
  });

  it("treats only hired and rejected as closed", () => {
    expect(isClosedStage("REJECTED")).toBe(true);
    expect(isClosedStage("ACCEPTED")).toBe(true);
    expect(isClosedStage("OFFER")).toBe(false);
    expect(isClosedStage("INTERVIEW")).toBe(false);
  });

  it("every stage value is unique", () => {
    const values = INTERVIEW_STAGES.map((s) => s.value);
    expect(new Set(values).size).toBe(values.length);
  });
});

// "AI interview" is the only stage that describes something the candidate
// DID rather than a decision the company made. Once they've sat it, offering
// it again invites a recruiter to mark a finished interview as not-yet-done,
// and nothing behind the option would re-run or re-invite anything.
describe("allowedStageTransitions", () => {
  it("offers every stage before the interview has been sat", () => {
    const allowed = allowedStageTransitions("INTERVIEW", false);
    expect(allowed).toEqual(INTERVIEW_STAGES.map((s) => s.value));
  });

  it("drops AI interview as a destination once the candidate has completed it", () => {
    const allowed = allowedStageTransitions("SHORTLISTED", true);
    expect(allowed).not.toContain("INTERVIEW");
    expect(allowed).toContain("REJECTED");
    expect(allowed).toContain("OFFER");
  });

  // A dropdown bound to the current value has to be able to render it, or the
  // control shows something the candidate isn't.
  it("always includes the candidate's current stage, even when otherwise unreachable", () => {
    expect(allowedStageTransitions("INTERVIEW", true)).toContain("INTERVIEW");
  });

  // Real hiring isn't a ratchet — an assessment gets cancelled, a rejection
  // was a mistake. Blocking backward moves would just mean recruiters
  // working around the tool.
  it("keeps every other stage reachable in both directions", () => {
    expect(canMoveToStage("OFFER", "SHORTLISTED", true)).toBe(true);
    expect(canMoveToStage("REJECTED", "FINAL_INTERVIEW", true)).toBe(true);
    expect(canMoveToStage("ACCEPTED", "REJECTED", true)).toBe(true);
  });
});

describe("canMoveToStage", () => {
  it("refuses a move back to the AI interview after it's been completed", () => {
    expect(canMoveToStage("SHORTLISTED", "INTERVIEW", true)).toBe(false);
  });

  it("allows it when the interview hasn't actually been sat", () => {
    expect(canMoveToStage("SHORTLISTED", "INTERVIEW", false)).toBe(true);
  });

  it("treats a no-op move as allowed so re-saving the same stage never errors", () => {
    expect(canMoveToStage("INTERVIEW", "INTERVIEW", true)).toBe(true);
  });

  it("rejects anything outside the vocabulary regardless of interview state", () => {
    expect(canMoveToStage("INTERVIEW", "UNDER_REVIEW", false)).toBe(false);
    expect(canMoveToStage("INTERVIEW", "NONSENSE", false)).toBe(false);
  });
});
