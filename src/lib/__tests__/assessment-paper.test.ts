import { describe, it, expect } from "vitest";
import {
  buildBatteryQuestions,
  paperMaxScore,
  type RoleQuestionSource,
} from "@/lib/assessment-paper";
import { buildSectionPlan, DEFAULT_SECTIONS, planTotalItems } from "@/lib/assessment-sections";
import { POINTS_PER_ITEM } from "@/lib/assessment-roles";
import { validateQuestion } from "@/lib/assessment-questions";

function roleQuestion(order: number, overrides: Partial<RoleQuestionSource> = {}): RoleQuestionSource {
  return {
    order,
    type: "MCQ_SINGLE",
    prompt: `role question ${order}`,
    codeSnippet: null,
    language: null,
    options: ["a", "b", "c", "d"],
    correctOptions: [1],
    expectedAnswer: null,
    rubric: null,
    points: POINTS_PER_ITEM,
    skill: "API design",
    ...overrides,
  };
}

const roleQuestions = Array.from({ length: 10 }, (_, i) => roleQuestion(i + 1));
const plan = buildSectionPlan({ sections: DEFAULT_SECTIONS, roleItemCount: 10 });

function build(seed = "template-1") {
  return buildBatteryQuestions({ plan, roleQuestions, seed });
}

describe("buildBatteryQuestions", () => {
  it("assembles every section with no warnings", () => {
    const paper = build();
    expect(paper.warnings).toEqual([]);
    expect(paper.questions.length).toBe(planTotalItems(plan));
  });

  it("lays the sections out in sitting order", () => {
    const sections = build().questions.map((q) => q.section);
    const firstIndexOf = (section: string) => sections.indexOf(section);
    expect(firstIndexOf("ENGLISH")).toBeLessThan(firstIndexOf("QUANTITATIVE"));
    expect(firstIndexOf("QUANTITATIVE")).toBeLessThan(firstIndexOf("PERSONALITY"));
    expect(firstIndexOf("PERSONALITY")).toBeLessThan(firstIndexOf("ROLE"));
  });

  it("numbers `order` globally and contiguously from 1", () => {
    // Global rather than per-section, because @@unique([assessmentId, order])
    // is global and the report renders one numbered list.
    const orders = build().questions.map((q) => q.order);
    expect(orders).toEqual(orders.map((_, i) => i + 1));
  });

  it("copies the role questions rather than referencing them", () => {
    const paper = build();
    const role = paper.questions.filter((q) => q.section === "ROLE");
    expect(role.length).toBe(10);
    expect(role[0].options).not.toBe(roleQuestions[0].options);
    expect(role[0].prompt).toBe("role question 1");
  });

  it("produces questions that all pass validateQuestion", () => {
    // The paper that goes in front of a candidate is held to the same bar as
    // AI output and recruiter edits. A bank item that fails here would reach
    // a real person's screen unanswerable.
    for (const q of build().questions) {
      const result = validateQuestion(q);
      expect(result, `${q.section} #${q.order}: ${q.prompt.slice(0, 50)}`).toEqual({ ok: true });
    }
  });
});

describe("the personality section carries no marks", () => {
  it("stores every work-style item at zero points", () => {
    // The single place a personality item could pick up marks. If this were
    // POINTS_PER_ITEM, the 30 unscored items would be 300 of the maximum —
    // most of the test's weight, on a section that is not a measure of
    // ability at all.
    const paper = build();
    const personality = paper.questions.filter((q) => q.section === "PERSONALITY");
    expect(personality.length).toBe(30);
    for (const q of personality) {
      expect(q.points, q.prompt).toBe(0);
      expect(q.type).toBe("LIKERT_5");
      expect(q.traitKey).toMatch(/^[OCEAS][+-]$/);
      expect(q.correctOptions).toEqual([]);
      expect(q.rubric).toBeNull();
    }
  });

  it("keeps the maximum to the scored sections only", () => {
    const paper = build();
    const scored = paper.questions.filter((q) => q.section !== "PERSONALITY");
    expect(paperMaxScore(paper.questions)).toBe(scored.length * POINTS_PER_ITEM);
    // And emphatically not this, which is the obvious wrong implementation.
    expect(paperMaxScore(paper.questions)).not.toBe(paper.questions.length * POINTS_PER_ITEM);
  });

  it("gives every other section real marks", () => {
    for (const q of build().questions.filter((q) => q.section !== "PERSONALITY")) {
      expect(q.points, `${q.section} #${q.order}`).toBeGreaterThan(0);
    }
  });
});

describe("the bank sections are identical for one template and differ across templates", () => {
  it("gives two candidates on the same template the same paper", () => {
    // What makes comparing their scores legitimate at all. Randomising per
    // candidate would be indefensible if a rejection were challenged.
    const a = build("template-A");
    const b = build("template-A");
    expect(a.questions.map((q) => q.bankItemId)).toEqual(b.questions.map((q) => q.bankItemId));
    expect(a.questions.map((q) => q.options)).toEqual(b.questions.map((q) => q.options));
  });

  it("gives two different templates different bank items", () => {
    // What stops one leaked paper being every company's paper.
    const a = build("template-A").questions.filter((q) => q.section === "ENGLISH");
    const b = build("template-B").questions.filter((q) => q.section === "ENGLISH");
    expect(a.map((q) => q.bankItemId)).not.toEqual(b.map((q) => q.bankItemId));
  });

  it("stamps a bank id on banked items and leaves it null on role questions", () => {
    // The audit handle: "which English question was question 4?" has to stay
    // answerable months later, including after the bank is edited.
    for (const q of build().questions) {
      if (q.section === "ROLE") expect(q.bankItemId).toBeNull();
      else expect(q.bankItemId, `${q.section} #${q.order}`).toBeTruthy();
    }
  });
});

describe("a short or empty section degrades rather than failing", () => {
  it("warns instead of throwing when the role questions are missing", () => {
    // A template that was never generated is our problem to fix, not a
    // reason to show a candidate an error page on a test they were invited
    // to. The assessment is still issued, one section lighter, and the
    // recruiter is told.
    const paper = buildBatteryQuestions({ plan, roleQuestions: [], seed: "s" });
    expect(paper.warnings.join(" ")).toMatch(/role section has no questions/i);
    expect(paper.questions.length).toBeGreaterThan(0);
    expect(paper.questions.some((q) => q.section === "ROLE")).toBe(false);
  });

  it("builds a battery with sections switched off", () => {
    const roleOnly = buildSectionPlan({ sections: ["ROLE"], roleItemCount: 10 });
    const paper = buildBatteryQuestions({ plan: roleOnly, roleQuestions, seed: "s" });
    expect(paper.warnings).toEqual([]);
    expect(paper.questions.length).toBe(10);
    expect(new Set(paper.questions.map((q) => q.section))).toEqual(new Set(["ROLE"]));
  });

  it("sorts the role questions by their template order", () => {
    const shuffled = [roleQuestion(3), roleQuestion(1), roleQuestion(2)];
    const paper = buildBatteryQuestions({
      plan: buildSectionPlan({ sections: ["ROLE"], roleItemCount: 3 }),
      roleQuestions: shuffled,
      seed: "s",
    });
    expect(paper.questions.map((q) => q.prompt)).toEqual([
      "role question 1",
      "role question 2",
      "role question 3",
    ]);
  });
});

describe("the reading passages", () => {
  it("attaches a passage to the comprehension and table-reading items", () => {
    const paper = build();
    const withPassage = paper.questions.filter((q) => q.passage);
    expect(withPassage.length).toBeGreaterThan(0);
    // Passages belong to the aptitude sections, and are rendered as prose
    // rather than in the monospace code block codeSnippet uses.
    for (const q of withPassage) {
      expect(["ENGLISH", "QUANTITATIVE"]).toContain(q.section);
      expect(q.codeSnippet).toBeNull();
    }
  });

  it("repeats a shared passage onto each item that uses it", () => {
    // Items are shuffled within a category when a paper is drawn, so a
    // passage stored once and referenced would get separated from half its
    // questions. Every item carries its own copy instead.
    const paper = build();
    for (const q of paper.questions.filter((q) => q.section === "QUANTITATIVE" && q.passage)) {
      expect(q.passage!.length).toBeGreaterThan(10);
    }
  });
});
