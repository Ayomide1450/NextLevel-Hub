import { describe, it, expect } from "vitest";
import {
  ASSESSMENT_ITEM_TYPES,
  ASSESSMENT_ROLE_FAMILIES,
  DEFAULT_ROLE_FAMILY,
  MAX_DURATION_SECONDS,
  MIN_DURATION_SECONDS,
  clampDurationSeconds,
  clampExtraTimeSeconds,
  getRoleFamily,
  inferRoleFamily,
  isObjectiveItemType,
  isTraitItemType,
  itemTypeNeedsRubric,
  itemTypeScoring,
  itemTypeUsesOptions,
  maxScoreFor,
  questionCountFor,
  totalAllowedSeconds,
} from "@/lib/assessment-roles";

describe("role family catalogue", () => {
  it("every family declares a usable item mix and competency list", () => {
    for (const family of ASSESSMENT_ROLE_FAMILIES) {
      expect(family.itemMix.length, family.value).toBeGreaterThan(0);
      // Ten per family. The role section used to be six or seven items,
      // which is too thin to say much about anyone — and it is only one of
      // four sections now, so the battery as a whole runs past sixty.
      expect(questionCountFor(family), family.value).toBe(10);
      // A family with one competency can't produce a per-skill breakdown
      // worth reading, which is the thing that makes a score explainable.
      expect(family.skills.length, family.value).toBeGreaterThanOrEqual(4);
    }
  });

  it("only uses item types that actually exist", () => {
    const known = new Set(ASSESSMENT_ITEM_TYPES.map((t) => t.value));
    for (const family of ASSESSMENT_ROLE_FAMILIES) {
      for (const entry of family.itemMix) {
        expect(known.has(entry.type), `${family.value}/${entry.type}`).toBe(true);
      }
    }
  });

  it("keeps every default duration inside the bounds a recruiter may set", () => {
    for (const family of ASSESSMENT_ROLE_FAMILIES) {
      expect(family.defaultDurationSeconds, family.value).toBeGreaterThanOrEqual(MIN_DURATION_SECONDS);
      expect(family.defaultDurationSeconds, family.value).toBeLessThanOrEqual(MAX_DURATION_SECONDS);
    }
  });

  it("gives code-bearing item types a language, and withholds one otherwise", () => {
    for (const family of ASSESSMENT_ROLE_FAMILIES) {
      const hasCodeItems = family.itemMix.some(
        (e) => e.type === "CODE_SPOT_BUG" || e.type === "CODE_WRITE"
      );
      // A code question with no language to render it in is a question the
      // generator has to guess at.
      if (hasCodeItems) expect(family.codeLanguage, family.value).not.toBeNull();
      else expect(family.codeLanguage, family.value).toBeNull();
    }
  });

  it("has no duplicate family values", () => {
    const values = ASSESSMENT_ROLE_FAMILIES.map((f) => f.value);
    expect(new Set(values).size).toBe(values.length);
  });

  it("scores every family out of a non-zero maximum", () => {
    for (const family of ASSESSMENT_ROLE_FAMILIES) {
      expect(maxScoreFor(family), family.value).toBeGreaterThan(0);
    }
  });
});

describe("item type properties", () => {
  it("puts every item type in exactly one of the three scoring modes", () => {
    // Three, not two. An earlier version of this test asserted
    // `isObjectiveItemType === !itemTypeNeedsRubric`, which was true while
    // there were only AUTO and RUBRIC items — and which a TRAIT item has to
    // break, because it is neither auto-marked nor rubric-marked. It is not
    // marked at all.
    for (const type of ASSESSMENT_ITEM_TYPES) {
      const modes = [
        isObjectiveItemType(type.value),
        itemTypeNeedsRubric(type.value),
        isTraitItemType(type.value),
      ];
      expect(modes.filter(Boolean).length, type.value).toBe(1);
    }
  });

  it("makes the work-style statement the only unmarked type", () => {
    expect(ASSESSMENT_ITEM_TYPES.filter((t) => t.scoring === "TRAIT").map((t) => t.value)).toEqual([
      "LIKERT_5",
    ]);
    // Neither an answer key nor a rubric — there is nothing to be right
    // about. Collapsing TRAIT into "not objective" is what would make a
    // questionnaire demand a rubric and then quietly acquire a score.
    expect(itemTypeNeedsRubric("LIKERT_5")).toBe(false);
    expect(isObjectiveItemType("LIKERT_5")).toBe(false);
  });

  it("falls back to RUBRIC for an unrecognised type", () => {
    // A human looking at something unrecognised is the safe outcome;
    // auto-marking it would invent a result.
    expect(itemTypeScoring("SOMETHING_NEW")).toBe("RUBRIC");
    expect(isObjectiveItemType("SOMETHING_NEW")).toBe(false);
    expect(isTraitItemType("SOMETHING_NEW")).toBe(false);
  });

  it("marks spot-the-bug as objective — it is scored from a key, not a rubric", () => {
    // Pins the design decision: the diagnosis is multiple choice precisely
    // so a candidate's result does not rest on a model reading their prose.
    expect(isObjectiveItemType("CODE_SPOT_BUG")).toBe(true);
    expect(itemTypeUsesOptions("CODE_SPOT_BUG")).toBe(true);
  });

  it("gives written types no options", () => {
    expect(itemTypeUsesOptions("SHORT_TEXT")).toBe(false);
    expect(itemTypeUsesOptions("SCENARIO")).toBe(false);
    expect(itemTypeUsesOptions("CODE_WRITE")).toBe(false);
  });
});

describe("inferRoleFamily", () => {
  it("prefers a specific engineering family over the generic one", () => {
    // The ordering bug this guards against: SOFTWARE_GENERAL's keywords
    // ("engineer", "developer") are substrings of almost every specific
    // title, so matching it first would make FRONTEND unreachable.
    expect(inferRoleFamily("Senior Frontend Engineer")).toBe("FRONTEND");
    expect(inferRoleFamily("Backend Engineer (Node)")).toBe("BACKEND");
    expect(inferRoleFamily("React Developer")).toBe("FRONTEND");
  });

  it("still finds the generic software family for an unqualified title", () => {
    expect(inferRoleFamily("Software Engineer")).toBe("SOFTWARE_GENERAL");
    expect(inferRoleFamily("Full Stack Developer")).toBe("SOFTWARE_GENERAL");
  });

  it("recognises non-technical families", () => {
    expect(inferRoleFamily("Account Executive")).toBe("SALES");
    expect(inferRoleFamily("Customer Support Specialist")).toBe("SUPPORT");
    expect(inferRoleFamily("Product Manager")).toBe("PRODUCT");
    expect(inferRoleFamily("Financial Analyst")).toBe("FINANCE");
    expect(inferRoleFamily("UX Designer")).toBe("DESIGN");
    expect(inferRoleFamily("Data Analyst")).toBe("DATA");
  });

  it("is case and spacing insensitive", () => {
    expect(inferRoleFamily("  FRONT-END ENGINEER  ")).toBe("FRONTEND");
  });

  it("falls back to the job description only when the title says nothing", () => {
    expect(inferRoleFamily("Associate II", "You will own our React component library.")).toBe(
      "FRONTEND"
    );
  });

  it("does not let the job description override a clear title", () => {
    // A frontend JD mentions APIs and a backend JD mentions React, which is
    // exactly why the title is checked alone first.
    expect(
      inferRoleFamily("Frontend Engineer", "You will consume our backend API and write SQL reports.")
    ).toBe("FRONTEND");
  });

  it("falls back to GENERAL when nothing matches", () => {
    expect(inferRoleFamily("Chief Vibes Officer")).toBe(DEFAULT_ROLE_FAMILY);
    expect(inferRoleFamily("")).toBe(DEFAULT_ROLE_FAMILY);
  });

  it("GENERAL is a real, usable test rather than a stub", () => {
    const general = getRoleFamily(DEFAULT_ROLE_FAMILY);
    expect(questionCountFor(general)).toBeGreaterThanOrEqual(5);
    expect(general.itemMix.some((e) => e.type === "SCENARIO")).toBe(true);
  });
});

describe("getRoleFamily", () => {
  it("falls back rather than throwing on a value written by a future version", () => {
    // Same contract as interviewStageLabel: an unknown stored value must not
    // break an existing report.
    expect(getRoleFamily("QUANTUM_ALCHEMY").value).toBe(DEFAULT_ROLE_FAMILY);
    expect(getRoleFamily(null).value).toBe(DEFAULT_ROLE_FAMILY);
    expect(getRoleFamily(undefined).value).toBe(DEFAULT_ROLE_FAMILY);
  });
});

describe("duration clamping", () => {
  it("holds the floor and the ceiling", () => {
    expect(clampDurationSeconds(30)).toBe(MIN_DURATION_SECONDS);
    expect(clampDurationSeconds(10 * 60 * 60)).toBe(MAX_DURATION_SECONDS);
    expect(clampDurationSeconds(25 * 60)).toBe(25 * 60);
  });

  it("survives garbage rather than producing NaN", () => {
    expect(clampDurationSeconds(Number.NaN)).toBe(MIN_DURATION_SECONDS);
    expect(clampDurationSeconds(Number.POSITIVE_INFINITY)).toBe(MIN_DURATION_SECONDS);
  });

  it("treats a negative or absent accommodation as none", () => {
    expect(clampExtraTimeSeconds(-60)).toBe(0);
    expect(clampExtraTimeSeconds(0)).toBe(0);
    expect(clampExtraTimeSeconds(Number.NaN)).toBe(0);
  });

  it("adds an accommodation on top of the standard duration", () => {
    // Both numbers stay visible on the report; this is only their sum.
    expect(totalAllowedSeconds({ durationSeconds: 1800, extraTimeSeconds: 600 })).toBe(2400);
    expect(totalAllowedSeconds({ durationSeconds: 1800 })).toBe(1800);
    expect(totalAllowedSeconds({ durationSeconds: null })).toBe(MIN_DURATION_SECONDS);
  });
});
