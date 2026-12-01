import { describe, it, expect } from "vitest";
import {
  autoScoreAnswer,
  buildRubricPrompt,
  resolveAnswerPoints,
  scoredQuestionsOnly,
  summarizeAssessmentScore,
  type ScorableAnswer,
  type ScorableQuestion,
} from "@/lib/assessment-scoring";

function question(overrides: Partial<ScorableQuestion> = {}): ScorableQuestion {
  return {
    id: "q1",
    order: 1,
    type: "MCQ_SINGLE",
    prompt: "Which line is the defect?",
    options: ["a", "b", "c", "d"],
    correctOptions: [1],
    expectedAnswer: null,
    rubric: null,
    points: 10,
    skill: "CSS layout",
    ...overrides,
  };
}

function answer(overrides: Partial<ScorableAnswer> = {}): ScorableAnswer {
  return {
    questionId: "q1",
    responseText: null,
    selectedOptions: [],
    ...overrides,
  };
}

describe("autoScoreAnswer — objective items", () => {
  it("awards full marks for the right single answer", () => {
    expect(autoScoreAnswer(question(), answer({ selectedOptions: [1] }))).toEqual({
      autoCorrect: true,
      pointsAwarded: 10,
    });
  });

  it("awards zero for the wrong one", () => {
    expect(autoScoreAnswer(question(), answer({ selectedOptions: [3] }))).toEqual({
      autoCorrect: false,
      pointsAwarded: 0,
    });
  });

  it("treats an unanswered objective question as wrong, not unscored", () => {
    // The candidate was shown it and the clock ran. Zero is the honest record.
    expect(autoScoreAnswer(question(), answer({ selectedOptions: [] }))).toEqual({
      autoCorrect: false,
      pointsAwarded: 0,
    });
    expect(autoScoreAnswer(question(), null)).toEqual({ autoCorrect: false, pointsAwarded: 0 });
  });

  it("rejects a multi-select on a single-answer question", () => {
    expect(autoScoreAnswer(question(), answer({ selectedOptions: [1, 2] })).pointsAwarded).toBe(0);
  });

  it("ignores option indexes outside the range", () => {
    expect(autoScoreAnswer(question(), answer({ selectedOptions: [99] })).pointsAwarded).toBe(0);
  });

  it("scores spot-the-bug the same way as an MCQ", () => {
    const q = question({ type: "CODE_SPOT_BUG", correctOptions: [2] });
    expect(autoScoreAnswer(q, answer({ selectedOptions: [2] })).pointsAwarded).toBe(10);
  });
});

describe("autoScoreAnswer — MCQ_MULTI partial credit", () => {
  const q = question({ type: "MCQ_MULTI", correctOptions: [0, 1] });

  it("awards full marks for exactly the right set", () => {
    expect(autoScoreAnswer(q, answer({ selectedOptions: [0, 1] }))).toEqual({
      autoCorrect: true,
      pointsAwarded: 10,
    });
  });

  it("gives partial credit for one of two right, with nothing wrong", () => {
    const result = autoScoreAnswer(q, answer({ selectedOptions: [0] }));
    expect(result.pointsAwarded).toBe(5);
    expect(result.autoCorrect).toBe(false);
  });

  it("gives nothing for selecting every option", () => {
    // The whole reason the penalty exists: credit for correct picks alone
    // would make "select all" a guaranteed full mark.
    expect(autoScoreAnswer(q, answer({ selectedOptions: [0, 1, 2, 3] })).pointsAwarded).toBe(0);
  });

  it("penalises a wrong pick alongside a right one", () => {
    // 1/2 right minus 1/2 wrong = 0.
    expect(autoScoreAnswer(q, answer({ selectedOptions: [0, 2] })).pointsAwarded).toBe(0);
  });

  it("never goes negative", () => {
    // Negative marking punishes a guess harder than a blank, which measures
    // risk appetite rather than knowledge.
    expect(autoScoreAnswer(q, answer({ selectedOptions: [2, 3] })).pointsAwarded).toBe(0);
  });
});

describe("autoScoreAnswer — items it must refuse to mark", () => {
  it("returns null, not zero, for written answers", () => {
    // Null means "nothing has judged this yet". A zero would render an
    // unreviewed written answer as a failed one.
    for (const type of ["SHORT_TEXT", "SCENARIO", "CODE_WRITE"]) {
      const result = autoScoreAnswer(
        question({ type, options: [], correctOptions: [], rubric: "r" }),
        answer({ responseText: "A thoughtful answer." })
      );
      expect(result, type).toEqual({ autoCorrect: null, pointsAwarded: null });
    }
  });

  it("refuses to mark a question whose key is broken rather than failing the candidate", () => {
    const broken = question({ correctOptions: [] });
    expect(autoScoreAnswer(broken, answer({ selectedOptions: [1] }))).toEqual({
      autoCorrect: null,
      pointsAwarded: null,
    });
  });
});

describe("resolveAnswerPoints — precedence", () => {
  const q = question();

  it("prefers a reviewer's override over everything", () => {
    const result = resolveAnswerPoints(q, answer({ overrideScore: 7, pointsAwarded: 10, aiScore: 3 }));
    expect(result).toEqual({ points: 7, source: "OVERRIDE" });
  });

  it("prefers the deterministic mark over the AI suggestion", () => {
    // The AI is last because it is the only one of the three that nothing
    // has verified — it fills a gap rather than competing with a real result.
    expect(resolveAnswerPoints(q, answer({ pointsAwarded: 10, aiScore: 2 }))).toEqual({
      points: 10,
      source: "AUTO",
    });
  });

  it("falls back to the AI suggestion when there is no other mark", () => {
    expect(resolveAnswerPoints(q, answer({ aiScore: 6 }))).toEqual({ points: 6, source: "AI" });
  });

  it("reports UNSCORED rather than zero when nothing has marked it", () => {
    expect(resolveAnswerPoints(q, answer())).toEqual({ points: null, source: "UNSCORED" });
    expect(resolveAnswerPoints(q, null)).toEqual({ points: null, source: "UNSCORED" });
  });

  it("clamps an override to the question's ceiling", () => {
    // A typo in the reviewer's box must not produce a total above the
    // maximum, which would make every comparison meaningless.
    expect(resolveAnswerPoints(q, answer({ overrideScore: 900 })).points).toBe(10);
    expect(resolveAnswerPoints(q, answer({ overrideScore: -5 })).points).toBe(0);
  });

  it("respects a zero override as a real decision", () => {
    expect(resolveAnswerPoints(q, answer({ overrideScore: 0, pointsAwarded: 10 }))).toEqual({
      points: 0,
      source: "OVERRIDE",
    });
  });
});

describe("buildRubricPrompt — the Groq JSON-mode requirement", () => {
  it("contains the literal word 'json'", () => {
    // Regression test for a bug found in a real browser run, not by any
    // unit test: Groq (the primary provider) rejects a request using
    // response_format: json_object with HTTP 400 unless the word "json"
    // appears somewhere in the messages. Because suggestRubricScores is
    // deliberately fire-and-forget, the only symptom was that every written
    // answer silently came back with no AI suggestion at all.
    expect(buildRubricPrompt().toLowerCase()).toContain("json");
  });

  it("still tells the model its score is a suggestion for a human", () => {
    // The other property worth pinning: the prompt must never present the
    // model as the decision-maker.
    const prompt = buildRubricPrompt().toLowerCase();
    expect(prompt).toContain("suggestion");
    expect(prompt).toContain("human reviewer");
  });

  it("forbids scoring on polish rather than substance", () => {
    // Guards the fairness rule — a non-native English speaker must not lose
    // marks for phrasing on a question that isn't testing writing.
    const prompt = buildRubricPrompt().toLowerCase();
    expect(prompt).toContain("non-native");
  });
});

describe("summarizeAssessmentScore", () => {
  const questions: ScorableQuestion[] = [
    question({ id: "a", order: 1, correctOptions: [0], skill: "CSS layout" }),
    question({ id: "b", order: 2, correctOptions: [0], skill: "CSS layout" }),
    question({
      id: "c",
      order: 3,
      type: "SCENARIO",
      options: [],
      correctOptions: [],
      rubric: "r",
      skill: "accessibility",
    }),
  ];

  it("keeps the deterministic total separate from the resolved one", () => {
    // "The machine scored 10/20 and the reviewer settled on 16" has to stay
    // auditable; one overwritten column cannot say it.
    const summary = summarizeAssessmentScore(questions, [
      { questionId: "a", responseText: null, selectedOptions: [0], pointsAwarded: 10 },
      { questionId: "b", responseText: null, selectedOptions: [3], pointsAwarded: 0 },
      { questionId: "c", responseText: "An answer", selectedOptions: [], aiScore: 6 },
    ]);

    expect(summary.autoPoints).toBe(10);
    expect(summary.autoAvailable).toBe(20);
    expect(summary.resolvedPoints).toBe(16);
    expect(summary.maxPoints).toBe(30);
    expect(summary.percent).toBe(53);
  });

  it("counts what the reviewer still has to mark", () => {
    const summary = summarizeAssessmentScore(questions, [
      { questionId: "a", responseText: null, selectedOptions: [0], pointsAwarded: 10 },
      { questionId: "b", responseText: null, selectedOptions: [], pointsAwarded: 0 },
      { questionId: "c", responseText: "An answer", selectedOptions: [] },
    ]);
    expect(summary.unscoredCount).toBe(1);
    expect(summary.unansweredCount).toBe(1);
  });

  it("breaks the score down by competency", () => {
    // The per-skill view is what makes a score explainable to a candidate
    // who asks why they were rejected.
    const summary = summarizeAssessmentScore(questions, [
      { questionId: "a", responseText: null, selectedOptions: [0], pointsAwarded: 10 },
      { questionId: "b", responseText: null, selectedOptions: [0], pointsAwarded: 10 },
      { questionId: "c", responseText: "x", selectedOptions: [], overrideScore: 5 },
    ]);

    const css = summary.skills.find((s) => s.skill === "CSS layout");
    expect(css).toEqual({ skill: "CSS layout", earned: 20, available: 20, percent: 100 });

    const a11y = summary.skills.find((s) => s.skill === "accessibility");
    expect(a11y).toEqual({ skill: "accessibility", earned: 5, available: 10, percent: 50 });
  });

  it("reports a null percent for a competency nothing has scored", () => {
    const summary = summarizeAssessmentScore([questions[2]], [
      { questionId: "c", responseText: "x", selectedOptions: [] },
    ]);
    expect(summary.skills[0].percent).toBeNull();
  });

  it("reports a null overall percent when nothing is scored at all", () => {
    const summary = summarizeAssessmentScore(questions, []);
    expect(summary.percent).toBeNull();
    expect(summary.unscoredCount).toBe(3);
    expect(summary.unansweredCount).toBe(3);
  });

  it("handles an empty test without dividing by zero", () => {
    const summary = summarizeAssessmentScore([], []);
    expect(summary.percent).toBeNull();
    expect(summary.maxPoints).toBe(0);
  });
});

describe("personality items are kept out of the score entirely", () => {
  // The highest-stakes invariant in the assessment feature. A work-style
  // statement that leaks into the scorer does not merely get counted — it
  // gets counted as worth POINTS_PER_ITEM, because `clampPoints` and
  // `summarizeAssessmentScore` both fall back to it when `points` is 0, and
  // a trait item is stored with `points: 0`. Thirty of them would be 300
  // marks of invented maximum.

  function likert(id: string): ScorableQuestion {
    return {
      id,
      order: 1,
      type: "LIKERT_5",
      prompt: "I check my work carefully before I hand it over.",
      options: ["Very inaccurate", "a", "b", "c", "Very accurate"],
      correctOptions: [],
      expectedAnswer: null,
      rubric: null,
      points: 0,
      skill: "Conscientiousness",
    };
  }

  it("scoredQuestionsOnly strips them", () => {
    const kept = scoredQuestionsOnly([question(), likert("p1"), likert("p2")]);
    expect(kept.map((q) => q.id)).toEqual(["q1"]);
  });

  it("adds nothing to the maximum", () => {
    const withOnlyScored = summarizeAssessmentScore([question()], []);
    const withPersonality = summarizeAssessmentScore(
      [question(), likert("p1"), likert("p2"), likert("p3")],
      []
    );
    expect(withPersonality.maxPoints).toBe(withOnlyScored.maxPoints);
    expect(withPersonality.maxPoints).toBe(10);
  });

  it("adds nothing to the unscored count the reviewer has to work through", () => {
    // Otherwise the reviewer is told thirty answers still need marking, and
    // thirty of them can never be marked.
    const summary = summarizeAssessmentScore([question(), likert("p1"), likert("p2")], [
      { questionId: "q1", responseText: null, selectedOptions: [1], pointsAwarded: 10 },
    ]);
    expect(summary.unscoredCount).toBe(0);
    expect(summary.unansweredCount).toBe(0);
  });

  it("contributes no competency row", () => {
    // `skill` on a trait item IS the trait name, so without the filter the
    // competency breakdown would list "Conscientiousness" alongside "CSS
    // layout" as though they were scored the same way.
    const summary = summarizeAssessmentScore([question(), likert("p1")], [
      { questionId: "q1", responseText: null, selectedOptions: [1], pointsAwarded: 10 },
      { questionId: "p1", responseText: null, selectedOptions: [4] },
    ]);
    expect(summary.skills.map((s) => s.skill)).toEqual(["CSS layout"]);
  });

  it("is never counted even when an answer row somehow carries marks", () => {
    // Defence against the one route that could still write a number onto a
    // trait answer: a stale or hand-written override. The filter is on the
    // QUESTION, not on the answer, so a marked trait row still cannot land
    // in a total.
    const summary = summarizeAssessmentScore([likert("p1")], [
      { questionId: "p1", responseText: null, selectedOptions: [4], overrideScore: 10, pointsAwarded: 10 },
    ]);
    expect(summary.resolvedPoints).toBe(0);
    expect(summary.maxPoints).toBe(0);
    expect(summary.percent).toBeNull();
  });

  it("autoScoreAnswer refuses to mark one", () => {
    expect(
      autoScoreAnswer(likert("p1"), { questionId: "p1", responseText: null, selectedOptions: [4] })
    ).toEqual({ autoCorrect: null, pointsAwarded: null });
  });
});
