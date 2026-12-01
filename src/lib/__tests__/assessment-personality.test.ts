import { describe, it, expect } from "vitest";
import {
  BAND_HIGH_MIN,
  BAND_LOW_MAX,
  LIKERT_POINTS,
  MIN_ITEMS_PER_TRAIT,
  PERSONALITY_CAVEAT,
  TRAITS,
  bandFor,
  buildTraitProfile,
  detectUninformativeResponses,
  isReverseKeyed,
  scoreLikert,
  type PersonalityItem,
  type PersonalityResponse,
} from "@/lib/assessment-personality";

/** Six items for one trait, three forward and three reverse — a real draw. */
function traitItems(trait: string, prefix = "q"): PersonalityItem[] {
  return [
    { questionId: `${prefix}1`, traitKey: `${trait}+` },
    { questionId: `${prefix}2`, traitKey: `${trait}+` },
    { questionId: `${prefix}3`, traitKey: `${trait}+` },
    { questionId: `${prefix}4`, traitKey: `${trait}-` },
    { questionId: `${prefix}5`, traitKey: `${trait}-` },
    { questionId: `${prefix}6`, traitKey: `${trait}-` },
  ];
}

/** Picks the same option index on every item — a straight-lined response set. */
function allPicking(items: PersonalityItem[], optionIndex: number): PersonalityResponse[] {
  return items.map((i) => ({ questionId: i.questionId, selectedOptions: [optionIndex] }));
}

describe("scoreLikert — reverse keying", () => {
  it("reads a forward item straight off the scale", () => {
    expect(scoreLikert(0, "C+")).toBe(1);
    expect(scoreLikert(4, "C+")).toBe(5);
    expect(scoreLikert(2, "C+")).toBe(3);
  });

  it("reflects a reverse-keyed item", () => {
    expect(scoreLikert(0, "C-")).toBe(5);
    expect(scoreLikert(4, "C-")).toBe(1);
    // The midpoint is its own reflection, which is the point of an odd scale.
    expect(scoreLikert(2, "C-")).toBe(3);
  });

  it("rejects an index outside the scale rather than clamping it", () => {
    // A clamp would turn a malformed or forged payload into a real-looking
    // answer. Null means "this did not count", which is honest.
    expect(scoreLikert(-1, "C+")).toBeNull();
    expect(scoreLikert(LIKERT_POINTS, "C+")).toBeNull();
    expect(scoreLikert(1.5, "C+")).toBeNull();
  });

  it("recognises the keying direction from the suffix", () => {
    expect(isReverseKeyed("O-")).toBe(true);
    expect(isReverseKeyed("O+")).toBe(false);
  });
});

describe("buildTraitProfile — the acquiescence defence", () => {
  it("lands a yes-to-everything response set at the midpoint, not the top", () => {
    // THE test for this module. A candidate who marks "Very accurate" on
    // every item gets 5s on the three forward items and 1s on the three
    // reverse ones, averaging exactly 3 — correctly read as an
    // uninformative response set rather than as a maximal score on every
    // trait. Without balanced reverse keying this would be 5.0 across the
    // board and the whole profile would be worthless.
    const items = traitItems("C");
    const profile = buildTraitProfile(items, allPicking(items, 4));

    expect(profile.traits[0].mean).toBe(3);
    expect(profile.traits[0].band).toBe("MODERATE");
  });

  it("lands a no-to-everything response set at the midpoint too", () => {
    const items = traitItems("C");
    const profile = buildTraitProfile(items, allPicking(items, 0));
    expect(profile.traits[0].mean).toBe(3);
  });

  it("reports a genuine lean when the answers are consistent", () => {
    // Someone genuinely high on conscientiousness agrees with the forward
    // items AND disagrees with the reverse ones.
    const items = traitItems("C");
    const profile = buildTraitProfile(items, [
      { questionId: "q1", selectedOptions: [4] },
      { questionId: "q2", selectedOptions: [4] },
      { questionId: "q3", selectedOptions: [3] },
      { questionId: "q4", selectedOptions: [0] },
      { questionId: "q5", selectedOptions: [0] },
      { questionId: "q6", selectedOptions: [1] },
    ]);
    expect(profile.traits[0].band).toBe("HIGH");
    expect(profile.traits[0].mean).toBeGreaterThan(BAND_HIGH_MIN);
  });

  it("reports a low lean the same way", () => {
    const items = traitItems("C");
    const profile = buildTraitProfile(items, [
      { questionId: "q1", selectedOptions: [0] },
      { questionId: "q2", selectedOptions: [0] },
      { questionId: "q3", selectedOptions: [1] },
      { questionId: "q4", selectedOptions: [4] },
      { questionId: "q5", selectedOptions: [4] },
      { questionId: "q6", selectedOptions: [3] },
    ]);
    expect(profile.traits[0].band).toBe("LOW");
    expect(profile.traits[0].mean).toBeLessThan(BAND_LOW_MAX);
  });
});

describe("buildTraitProfile — too few answers reports nothing", () => {
  it("returns a null mean below the minimum rather than a number", () => {
    // Three items is not a scale, and a mean of three answers renders
    // exactly as authoritatively on the page as a mean of six.
    const items = traitItems("E");
    const profile = buildTraitProfile(items, [
      { questionId: "q1", selectedOptions: [4] },
      { questionId: "q2", selectedOptions: [4] },
      { questionId: "q3", selectedOptions: [4] },
    ]);

    expect(MIN_ITEMS_PER_TRAIT).toBe(4);
    expect(profile.traits[0].mean).toBeNull();
    expect(profile.traits[0].band).toBeNull();
    expect(profile.traits[0].description).toBeNull();
    // The counts survive, so a recruiter sees "3 of 6 answered" rather than
    // a missing row they have to interpret.
    expect(profile.traits[0].answered).toBe(3);
    expect(profile.traits[0].total).toBe(6);
  });

  it("keeps the row for a trait nothing was answered on", () => {
    const items = traitItems("A");
    const profile = buildTraitProfile(items, []);
    expect(profile.traits.length).toBe(1);
    expect(profile.traits[0].answered).toBe(0);
    expect(profile.reportable).toBe(false);
  });

  it("reports a profile as soon as one trait clears the bar", () => {
    const profile = buildTraitProfile(
      [...traitItems("C", "c"), ...traitItems("O", "o")],
      allPicking(traitItems("C", "c"), 3)
    );
    expect(profile.reportable).toBe(true);
    expect(profile.traits.find((t) => t.key === "O")!.mean).toBeNull();
  });
});

describe("the profile is never a score", () => {
  it("exposes no points, total, percent or overall figure", () => {
    // A personality profile that acquires a total starts getting compared
    // and ranked, which is the thing this whole module exists to prevent.
    const items = traitItems("C");
    const profile = buildTraitProfile(items, allPicking(items, 3));

    expect(profile).not.toHaveProperty("points");
    expect(profile).not.toHaveProperty("score");
    expect(profile).not.toHaveProperty("total");
    expect(profile).not.toHaveProperty("percent");
    for (const trait of profile.traits) {
      expect(trait).not.toHaveProperty("points");
      expect(trait).not.toHaveProperty("percent");
    }
  });

  it("carries its own limitation with the data", () => {
    // Not a footnote someone can tidy away in the UI — it travels with the
    // bands, because the bands are meaningless without it.
    const items = traitItems("C");
    const profile = buildTraitProfile(items, allPicking(items, 3));
    expect(profile.caveat).toBe(PERSONALITY_CAVEAT);
    expect(profile.caveat.toLowerCase()).toContain("not a validated");
    expect(profile.caveat.toLowerCase()).toContain("not percentiles");
  });

  it("gives every trait a neutral description at both ends", () => {
    // No band may read as the good one. The low end of agreeableness is
    // "direct, holds a position", not "difficult" — for most roles there is
    // no preferable answer and for the rest it depends on the role.
    // Evaluative words only. Deliberately NOT "problem" — "comfortable
    // working on a problem nobody has solved" is a description of the work,
    // not a judgement about the person, and banning the noun would push the
    // copy into worse phrasing to satisfy a test.
    const banned = /\b(poor|weak|bad|worse|better|superior|inferior|deficien|lacking|concerning|unsuitable)/i;
    for (const trait of TRAITS) {
      expect(trait.high, trait.label).not.toMatch(banned);
      expect(trait.low, trait.label).not.toMatch(banned);
      // The actual product: a better next conversation.
      expect(trait.probe.length, trait.label).toBeGreaterThan(20);
    }
  });
});

describe("bandFor", () => {
  it("has a wide middle", () => {
    // With no normative sample the only honest reference is the scale's own
    // midpoint, so a trait is called out only when the answers lean clearly.
    // A narrow MODERATE band would sort most candidates into LOW or HIGH on
    // a few tenths, manufacturing a distinction the items cannot support.
    expect(bandFor(3.0)).toBe("MODERATE");
    expect(bandFor(2.7)).toBe("MODERATE");
    expect(bandFor(3.7)).toBe("MODERATE");
    expect(bandFor(BAND_LOW_MAX)).toBe("LOW");
    expect(bandFor(BAND_HIGH_MIN)).toBe("HIGH");
    expect(BAND_HIGH_MIN - BAND_LOW_MAX).toBeGreaterThan(1);
  });
});

describe("detectUninformativeResponses", () => {
  it("spots straight-lining", () => {
    const items = traitItems("C");
    const result = detectUninformativeResponses(allPicking(items, 4));
    expect(result.straightLined).toBe(true);
    expect(result.note).toMatch(/same answer/i);
  });

  it("spots an all-midpoint response set", () => {
    const items = traitItems("C");
    const result = detectUninformativeResponses(allPicking(items, 2));
    // Both patterns are true of this set; the note must describe one of
    // them rather than being null.
    expect(result.allMidpoint).toBe(true);
    expect(result.note).not.toBeNull();
  });

  it("says nothing about a varied response set", () => {
    const result = detectUninformativeResponses([
      { questionId: "a", selectedOptions: [4] },
      { questionId: "b", selectedOptions: [1] },
      { questionId: "c", selectedOptions: [3] },
      { questionId: "d", selectedOptions: [0] },
      { questionId: "e", selectedOptions: [2] },
      { questionId: "f", selectedOptions: [4] },
    ]);
    expect(result.straightLined).toBe(false);
    expect(result.allMidpoint).toBe(false);
    expect(result.note).toBeNull();
  });

  it("stays quiet when there is too little data to say anything", () => {
    // Two identical answers are not a pattern, and accusing someone of
    // clicking through on the strength of two is worse than saying nothing.
    const result = detectUninformativeResponses([
      { questionId: "a", selectedOptions: [4] },
      { questionId: "b", selectedOptions: [4] },
    ]);
    expect(result.note).toBeNull();
  });

  it("describes the data, never the person", () => {
    const items = traitItems("C");
    const note = detectUninformativeResponses(allPicking(items, 4)).note ?? "";
    // Same governing rule as interview-integrity and assessment-integrity:
    // observational wording, no accusation.
    expect(note).not.toMatch(/\b(cheat|dishonest|lied|lazy|faked)/i);
  });
});
