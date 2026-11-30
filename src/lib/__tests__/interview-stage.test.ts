import { describe, it, expect } from "vitest";
import {
  INTERVIEW_STAGES,
  DEFAULT_INTERVIEW_STAGE,
  isInterviewStage,
  interviewStageLabel,
  isClosedStage,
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
