import { describe, it, expect } from "vitest";
import {
  MCQ_OPTION_COUNT,
  assertExactlyOneOwner,
  toCandidateQuestion,
  validateQuestion,
  validateQuestionSet,
  type FullQuestion,
} from "@/lib/assessment-questions";

function fullQuestion(overrides: Partial<FullQuestion> = {}): FullQuestion {
  return {
    id: "q1",
    order: 1,
    section: "ROLE",
    type: "MCQ_SINGLE",
    prompt: "What does this return?",
    passage: null,
    codeSnippet: null,
    language: null,
    traitKey: null,
    bankItemId: null,
    options: ["a", "b", "c", "d"],
    correctOptions: [2],
    expectedAnswer: "c, because of hoisting",
    rubric: null,
    points: 10,
    skill: "JavaScript semantics",
    ...overrides,
  };
}

describe("toCandidateQuestion — the answer key must not reach the browser", () => {
  const safe = toCandidateQuestion(fullQuestion());

  it("omits correctOptions, expectedAnswer and rubric", () => {
    expect(safe).not.toHaveProperty("correctOptions");
    expect(safe).not.toHaveProperty("expectedAnswer");
    expect(safe).not.toHaveProperty("rubric");
  });

  it("omits traitKey, which is the personality section's answer key", () => {
    // A candidate holding traitKey knows which trait each work-style
    // statement loads on and in which direction, so they could answer every
    // item to manufacture whatever profile they wanted.
    const likert = toCandidateQuestion(
      fullQuestion({ type: "LIKERT_5", traitKey: "C-", correctOptions: [], points: 0 })
    );
    expect(likert).not.toHaveProperty("traitKey");
    expect(JSON.stringify(likert)).not.toContain("C-");
  });

  it("carries exactly the fields the candidate needs and no others", () => {
    // Pinned as an exact key list on purpose. This is the test that fails
    // when someone adds a column and the payload quietly starts shipping
    // it — which for this model could be the answer key to a live test.
    expect(Object.keys(safe).sort()).toEqual(
      [
        "codeSnippet",
        "id",
        "language",
        "options",
        // The candidate needs this to be told "Question 3 of 7".
        "order",
        "passage",
        "prompt",
        "section",
        "type",
      ].sort()
    );
  });

  it("does NOT show points — the candidate never sees a result", () => {
    // Reverses an earlier decision deliberately. Per-item marks only help a
    // candidate who will eventually see a score, and this product never
    // shows them one; all they do is publish the test's weighting and imply
    // a self-assessment that never arrives. See toCandidateQuestion.
    expect(safe).not.toHaveProperty("points");
  });

  it("does not show skill either", () => {
    // On a work-style item `skill` IS the trait name, and carving out a
    // per-section exception is the kind of conditional that leaks the first
    // time somebody adds a section.
    expect(safe).not.toHaveProperty("skill");
    expect(JSON.stringify(safe)).not.toContain("JavaScript semantics");
  });

  it("leaks nothing through a serialize round-trip", () => {
    const json = JSON.stringify(toCandidateQuestion(fullQuestion({ rubric: "SECRET RUBRIC" })));
    expect(json).not.toContain("SECRET RUBRIC");
    expect(json).not.toContain("hoisting");
  });
});

describe("assertExactlyOneOwner", () => {
  it("accepts a template-owned question", () => {
    expect(() => assertExactlyOneOwner({ templateId: "t1" })).not.toThrow();
  });

  it("accepts an assessment-owned snapshot", () => {
    expect(() => assertExactlyOneOwner({ assessmentId: "a1" })).not.toThrow();
  });

  it("rejects both — a question edited through a template while someone sits it", () => {
    expect(() => assertExactlyOneOwner({ templateId: "t1", assessmentId: "a1" })).toThrow();
  });

  it("rejects neither — an unreachable, unscoreable row", () => {
    expect(() => assertExactlyOneOwner({})).toThrow();
    expect(() => assertExactlyOneOwner({ templateId: null, assessmentId: null })).toThrow();
  });
});

describe("validateQuestion — the unanswerable cases", () => {
  it("accepts a well-formed single-answer MCQ", () => {
    expect(validateQuestion(fullQuestion())).toEqual({ ok: true });
  });

  it("rejects an MCQ with no correct option marked", () => {
    // The specific generation failure this exists for: an unanswerable
    // question that would silently cost a real candidate real marks.
    const result = validateQuestion(fullQuestion({ correctOptions: [] }));
    expect(result.ok).toBe(false);
  });

  it("rejects an MCQ where every option is correct", () => {
    const result = validateQuestion(fullQuestion({ correctOptions: [0, 1, 2, 3], type: "MCQ_MULTI" }));
    expect(result.ok).toBe(false);
  });

  it("rejects a single-answer MCQ with two keys", () => {
    expect(validateQuestion(fullQuestion({ correctOptions: [0, 1] })).ok).toBe(false);
  });

  it("accepts MCQ_MULTI with two of four correct", () => {
    expect(validateQuestion(fullQuestion({ type: "MCQ_MULTI", correctOptions: [0, 2] })).ok).toBe(true);
  });

  it("rejects an answer key pointing outside the options", () => {
    expect(validateQuestion(fullQuestion({ correctOptions: [9] })).ok).toBe(false);
    expect(validateQuestion(fullQuestion({ correctOptions: [-1] })).ok).toBe(false);
  });

  it(`requires exactly ${MCQ_OPTION_COUNT} options`, () => {
    expect(validateQuestion(fullQuestion({ options: ["a", "b"], correctOptions: [0] })).ok).toBe(false);
    expect(
      validateQuestion(fullQuestion({ options: ["a", "b", "c", "d", "e"], correctOptions: [0] })).ok
    ).toBe(false);
  });

  it("rejects duplicate or empty options", () => {
    expect(validateQuestion(fullQuestion({ options: ["a", "a", "c", "d"] })).ok).toBe(false);
    expect(validateQuestion(fullQuestion({ options: ["a", "", "c", "d"] })).ok).toBe(false);
  });

  it("rejects a spot-the-bug question with no code in it", () => {
    const result = validateQuestion({
      type: "CODE_SPOT_BUG",
      prompt: "Which line is wrong?",
      codeSnippet: "",
      options: ["a", "b", "c", "d"],
      correctOptions: [1],
    });
    expect(result.ok).toBe(false);
  });

  it("accepts a spot-the-bug question with a snippet and a key", () => {
    const result = validateQuestion({
      type: "CODE_SPOT_BUG",
      prompt: "Which of these is the defect?",
      codeSnippet: "useEffect(() => setCount(count + 1), [])",
      options: ["stale closure", "missing key prop", "wrong import", "unused variable"],
      correctOptions: [0],
    });
    expect(result).toEqual({ ok: true });
  });

  it("requires a rubric on every written type", () => {
    for (const type of ["SHORT_TEXT", "SCENARIO", "CODE_WRITE"]) {
      const withoutRubric = validateQuestion({
        type,
        prompt: "Describe your approach.",
        rubric: null,
      });
      expect(withoutRubric.ok, type).toBe(false);

      const withRubric = validateQuestion({
        type,
        prompt: "Describe your approach.",
        rubric: "Full marks: names the trade-off. Half: names one option only. Zero: off topic.",
      });
      expect(withRubric.ok, type).toBe(true);
    }
  });

  it("rejects options on a written question", () => {
    expect(
      validateQuestion({
        type: "SCENARIO",
        prompt: "What would you do?",
        rubric: "r",
        options: ["a", "b", "c", "d"],
      }).ok
    ).toBe(false);
  });

  it("rejects an unknown item type", () => {
    expect(validateQuestion({ type: "ESSAY_WITH_VIVA", prompt: "x" }).ok).toBe(false);
  });

  it("rejects an empty prompt", () => {
    expect(validateQuestion(fullQuestion({ prompt: "   " })).ok).toBe(false);
  });

  it("rejects nonsense point values", () => {
    expect(validateQuestion(fullQuestion({ points: 0 })).ok).toBe(false);
    expect(validateQuestion(fullQuestion({ points: -5 })).ok).toBe(false);
    expect(validateQuestion(fullQuestion({ points: 2.5 })).ok).toBe(false);
  });
});

describe("validateQuestionSet", () => {
  it("reports every problem, not just the first", () => {
    // A recruiter fixing a generated test should see all of it at once, and
    // the generator's retry needs the full list to correct against.
    const result = validateQuestionSet([
      fullQuestion({ correctOptions: [] }),
      fullQuestion(),
      fullQuestion({ prompt: "" }),
    ]);
    expect(result.ok).toBe(false);
    expect(result.problems.map((p) => p.index)).toEqual([0, 2]);
  });

  it("rejects an empty test", () => {
    const result = validateQuestionSet([]);
    expect(result.ok).toBe(false);
  });

  it("passes a clean set", () => {
    expect(validateQuestionSet([fullQuestion(), fullQuestion()])).toEqual({ ok: true, problems: [] });
  });
});
