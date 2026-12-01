import { describe, it, expect } from "vitest";
import {
  isLargePaste,
  summarizeAssessmentIntegrity,
  type AssessmentIntegrityInput,
} from "@/lib/assessment-integrity";

// Defaults for a clean, fully-monitored answer — each test overrides only
// the one signal it's about, so a new column on AssessmentAnswer doesn't
// mean editing every case here.
function ans(overrides: Partial<AssessmentIntegrityInput> = {}): AssessmentIntegrityInput {
  return {
    questionNumber: 1,
    tabSwitchCount: 0,
    pasteCount: 0,
    noFaceMs: 0,
    multiFaceMs: 0,
    faceMonitoringSupported: true,
    timeSpentMs: 60_000,
    answeredCorrectly: null,
    answered: true,
    ...overrides,
  };
}

function kinds(result: ReturnType<typeof summarizeAssessmentIntegrity>): string[] {
  return result.flags.map((f) => f.kind);
}

describe("the contract this module exists to hold", () => {
  it("never reports a verdict", () => {
    // There is intentionally no `cheated` boolean. A candidate can lose a
    // job over these signals and every one of them has an innocent
    // explanation.
    const result = summarizeAssessmentIntegrity([ans({ pasteCount: 50, tabSwitchCount: 50 })]);
    expect(result).not.toHaveProperty("cheated");
    expect(result).not.toHaveProperty("suspicious");
    expect(result).not.toHaveProperty("recommendation");
  });

  it("describes only what was observed, with no inference words", () => {
    const result = summarizeAssessmentIntegrity([
      ans({ pasteCount: 5, tabSwitchCount: 9, questionNumber: 2 }),
    ]);
    for (const flag of result.flags) {
      expect(flag.label.toLowerCase()).not.toMatch(/cheat|dishonest|suspicious|likely|probably/);
    }
  });
});

describe("clean vs unmonitored — the distinction that must not collapse", () => {
  it("reports clean when monitoring worked and nothing was observed", () => {
    const result = summarizeAssessmentIntegrity([ans({ questionNumber: 1 }), ans({ questionNumber: 2 })]);
    expect(result.flags).toEqual([]);
    expect(result.faceMonitoringAvailable).toBe(true);
    expect(result.clean).toBe(true);
  });

  it("is NOT clean when the browser never supported face monitoring", () => {
    // An unmonitored assessment and a clean one must never render
    // identically — otherwise missing data reads as a reassuring result.
    const result = summarizeAssessmentIntegrity([
      ans({ faceMonitoringSupported: false }),
      ans({ questionNumber: 2, faceMonitoringSupported: false }),
    ]);
    expect(result.flags).toEqual([]);
    expect(result.faceMonitoringAvailable).toBe(false);
    expect(result.clean).toBe(false);
  });

  it("does not read an unmonitored answer's zeroed counters as a face being present", () => {
    const result = summarizeAssessmentIntegrity([
      ans({ questionNumber: 1, faceMonitoringSupported: false, noFaceMs: 0 }),
      ans({ questionNumber: 2, faceMonitoringSupported: true, noFaceMs: 20_000 }),
    ]);
    const noFace = result.flags.find((f) => f.kind === "NO_FACE");
    expect(noFace?.questions).toEqual([2]);
  });
});

describe("tab switching", () => {
  it("ignores ordinary computer use", () => {
    const result = summarizeAssessmentIntegrity([ans({ tabSwitchCount: 2 })]);
    expect(kinds(result)).not.toContain("TAB_SWITCH");
  });

  it("flags a sustained pattern, summed across the attempt", () => {
    // Spread thinly is the pattern a per-question threshold would miss
    // entirely: one switch on each of five questions.
    const result = summarizeAssessmentIntegrity([
      ans({ questionNumber: 1, tabSwitchCount: 1 }),
      ans({ questionNumber: 2, tabSwitchCount: 1 }),
      ans({ questionNumber: 3, tabSwitchCount: 1 }),
      ans({ questionNumber: 4, tabSwitchCount: 1 }),
      ans({ questionNumber: 5, tabSwitchCount: 1 }),
    ]);
    const flag = result.flags.find((f) => f.kind === "TAB_SWITCH");
    expect(flag?.questions).toEqual([1, 2, 3, 4, 5]);
    expect(flag?.label).toContain("5 times");
  });

  it("is more forgiving than the interview's threshold", () => {
    // A 30-minute written test has real reasons to leave the page that a
    // 15-minute spoken interview does not.
    expect(kinds(summarizeAssessmentIntegrity([ans({ tabSwitchCount: 3 })]))).not.toContain(
      "TAB_SWITCH"
    );
  });
});

describe("pasting", () => {
  it("does not flag a single paste", () => {
    // A written test legitimately involves moving text — reformatting code,
    // fixing a typo by cut-and-paste. Flagging one would flag most
    // candidates on a code question and make the signal worthless.
    expect(kinds(summarizeAssessmentIntegrity([ans({ pasteCount: 1 })]))).not.toContain("PASTE");
    expect(kinds(summarizeAssessmentIntegrity([ans({ pasteCount: 2 })]))).not.toContain("PASTE");
  });

  it("flags repeated pasting with the questions it happened on", () => {
    const result = summarizeAssessmentIntegrity([
      ans({ questionNumber: 1, pasteCount: 2 }),
      ans({ questionNumber: 4, pasteCount: 2 }),
    ]);
    const flag = result.flags.find((f) => f.kind === "PASTE");
    expect(flag?.questions).toEqual([1, 4]);
    expect(flag?.label).toContain("4 times");
  });

  it("calls out a single large block separately from a count", () => {
    expect(isLargePaste(50)).toBe(false);
    expect(isLargePaste(900)).toBe(true);
  });
});

describe("presence", () => {
  it("ignores short detection gaps", () => {
    expect(kinds(summarizeAssessmentIntegrity([ans({ noFaceMs: 4_000 })]))).not.toContain("NO_FACE");
  });

  it("flags a sustained absence with the longest gap", () => {
    const result = summarizeAssessmentIntegrity([ans({ questionNumber: 3, noFaceMs: 25_000 })]);
    const flag = result.flags.find((f) => f.kind === "NO_FACE");
    expect(flag?.label).toContain("25s");
    expect(flag?.questions).toEqual([3]);
  });

  it("ignores someone walking past", () => {
    expect(kinds(summarizeAssessmentIntegrity([ans({ multiFaceMs: 2_000 })]))).not.toContain(
      "MULTI_FACE"
    );
  });

  it("flags a sustained second face", () => {
    const result = summarizeAssessmentIntegrity([ans({ multiFaceMs: 9_000 })]);
    expect(kinds(result)).toContain("MULTI_FACE");
  });
});

describe("fast-and-correct timing", () => {
  it("needs a pattern, not a single instance", () => {
    // One fast answer is a question they happened to know.
    const result = summarizeAssessmentIntegrity([
      ans({ questionNumber: 1, timeSpentMs: 2_000, answeredCorrectly: true }),
    ]);
    expect(kinds(result)).not.toContain("FAST_CORRECT");
  });

  it("flags three or more", () => {
    const result = summarizeAssessmentIntegrity([
      ans({ questionNumber: 1, timeSpentMs: 2_000, answeredCorrectly: true }),
      ans({ questionNumber: 2, timeSpentMs: 1_500, answeredCorrectly: true }),
      ans({ questionNumber: 3, timeSpentMs: 3_000, answeredCorrectly: true }),
    ]);
    const flag = result.flags.find((f) => f.kind === "FAST_CORRECT");
    expect(flag?.questions).toEqual([1, 2, 3]);
  });

  it("does NOT flag fast and wrong", () => {
    // Guessing to save time is a candidate managing a clock, not a concern.
    const result = summarizeAssessmentIntegrity([
      ans({ questionNumber: 1, timeSpentMs: 2_000, answeredCorrectly: false }),
      ans({ questionNumber: 2, timeSpentMs: 2_000, answeredCorrectly: false }),
      ans({ questionNumber: 3, timeSpentMs: 2_000, answeredCorrectly: false }),
    ]);
    expect(kinds(result)).not.toContain("FAST_CORRECT");
  });

  it("does not treat an unreported duration as instant", () => {
    // A zero timeSpentMs is an answer the client never timed, not an answer
    // given in no time at all.
    const result = summarizeAssessmentIntegrity([
      ans({ questionNumber: 1, timeSpentMs: 0, answeredCorrectly: true }),
      ans({ questionNumber: 2, timeSpentMs: 0, answeredCorrectly: true }),
      ans({ questionNumber: 3, timeSpentMs: 0, answeredCorrectly: true }),
    ]);
    expect(kinds(result)).not.toContain("FAST_CORRECT");
  });

  it("ignores written answers, which have no correct answer to be fast about", () => {
    const result = summarizeAssessmentIntegrity([
      ans({ questionNumber: 1, timeSpentMs: 2_000, answeredCorrectly: null }),
      ans({ questionNumber: 2, timeSpentMs: 2_000, answeredCorrectly: null }),
      ans({ questionNumber: 3, timeSpentMs: 2_000, answeredCorrectly: null }),
    ]);
    expect(kinds(result)).not.toContain("FAST_CORRECT");
  });
});

describe("running out of time — a flag that protects the candidate", () => {
  it("says so, and names what went unanswered", () => {
    // Without this, the fairest explanation for an unfinished test is
    // indistinguishable from the least fair conclusion about the candidate.
    const result = summarizeAssessmentIntegrity(
      [
        ans({ questionNumber: 1 }),
        ans({ questionNumber: 2, answered: false }),
        ans({ questionNumber: 3, answered: false }),
      ],
      { timedOut: true }
    );
    const flag = result.flags.find((f) => f.kind === "RAN_OUT_OF_TIME");
    expect(flag?.questions).toEqual([2, 3]);
    expect(flag?.label).toContain("time limit");
  });

  it("still reports it when every question had an answer saved", () => {
    const result = summarizeAssessmentIntegrity([ans({ questionNumber: 1 })], { timedOut: true });
    const flag = result.flags.find((f) => f.kind === "RAN_OUT_OF_TIME");
    expect(flag?.questions).toEqual([]);
    expect(flag?.label).toContain("every question had an answer saved");
  });

  it("means the attempt is not reported as clean", () => {
    // There is something the reviewer needs to know before reading the score.
    const result = summarizeAssessmentIntegrity([ans()], { timedOut: true });
    expect(result.clean).toBe(false);
  });

  it("is absent on a normal submission", () => {
    expect(kinds(summarizeAssessmentIntegrity([ans()]))).not.toContain("RAN_OUT_OF_TIME");
  });
});

describe("an empty attempt", () => {
  it("reports unmonitored rather than clean", () => {
    const result = summarizeAssessmentIntegrity([]);
    expect(result.flags).toEqual([]);
    expect(result.faceMonitoringAvailable).toBe(false);
    expect(result.clean).toBe(false);
  });
});
