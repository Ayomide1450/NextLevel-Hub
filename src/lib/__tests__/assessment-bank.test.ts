import { describe, it, expect } from "vitest";
import {
  blueprintSize,
  drawPaper,
  seededShuffle,
  seededRandom,
  validateBank,
  type Bank,
  type BankItem,
} from "@/lib/assessment-bank";
import { ENGLISH_BANK, ENGLISH_BLUEPRINT } from "@/lib/assessment-bank-english";
import { QUANTITATIVE_BANK, QUANTITATIVE_BLUEPRINT } from "@/lib/assessment-bank-quantitative";
import {
  PERSONALITY_BANK,
  PERSONALITY_BLUEPRINT,
  LIKERT_OPTIONS,
} from "@/lib/assessment-bank-personality";

function mcq(id: string, category: string, correct = 0): BankItem {
  return {
    id,
    type: "MCQ_SINGLE",
    category,
    skill: "test",
    prompt: `prompt ${id}`,
    options: ["w", "x", "y", "z"],
    correctOptions: [correct],
  };
}

// --- The three shipped banks ---------------------------------------------
//
// Validated by a test rather than at runtime: a bank is static content in
// this repo, so a problem with it is a problem at author time. Discovering a
// broken item on a candidate's screen is too late, and re-checking 80 items
// on every request pays forever for a mistake that can only be made once.

describe("the shipped banks are internally coherent", () => {
  const banks: Array<[string, Bank]> = [
    ["english", ENGLISH_BANK],
    ["quantitative", QUANTITATIVE_BANK],
    ["personality", PERSONALITY_BANK],
  ];

  for (const [name, bank] of banks) {
    it(`${name}: passes validateBank`, () => {
      expect(validateBank(bank), name).toEqual([]);
    });

    it(`${name}: can fill its blueprint, with a real pool to draw from`, () => {
      const drawn = drawPaper(bank, "seed");
      expect(drawn.shortfalls, name).toEqual([]);
      expect(drawn.items.length, name).toBe(blueprintSize(bank.blueprint));
      // A pool the same size as the paper is not a pool — every candidate
      // for every role would then get literally the same items, which is
      // the exposure problem the seeded draw exists to reduce.
      expect(bank.items.length, name).toBeGreaterThan(drawn.items.length);
    });
  }

  it("draws the item counts the four-section battery expects", () => {
    expect(blueprintSize(ENGLISH_BLUEPRINT)).toBe(12);
    expect(blueprintSize(QUANTITATIVE_BLUEPRINT)).toBe(12);
    expect(blueprintSize(PERSONALITY_BLUEPRINT)).toBe(30);
  });
});

describe("the personality bank's keying balance", () => {
  it("draws exactly three forward and three reverse items for every trait", () => {
    // The single most important property of this bank. Acquiescence bias is
    // real and large: without balanced reverse keying, a candidate who
    // agrees with everything scores maximally on all five traits and the
    // profile means nothing. Balance is guaranteed by the blueprint using
    // separate POS/NEG categories rather than by luck of the draw, and this
    // is the test that says so.
    const drawn = drawPaper(PERSONALITY_BANK, "any-seed");
    const byTrait = new Map<string, { pos: number; neg: number }>();

    for (const item of drawn.items) {
      const trait = item.traitKey!.charAt(0);
      const bucket = byTrait.get(trait) ?? { pos: 0, neg: 0 };
      if (item.traitKey!.endsWith("+")) bucket.pos += 1;
      else bucket.neg += 1;
      byTrait.set(trait, bucket);
    }

    expect([...byTrait.keys()].sort()).toEqual(["A", "C", "E", "O", "S"]);
    for (const [trait, counts] of byTrait) {
      expect(counts, trait).toEqual({ pos: 3, neg: 3 });
    }
  });

  it("never shuffles the Likert scale", () => {
    // "Strongly disagree ... strongly agree" shuffled is not a scale, it is
    // nonsense — and scoreLikert reads the chosen INDEX, so a shuffled
    // scale would silently invert half the answers.
    const drawn = drawPaper(PERSONALITY_BANK, "whatever");
    for (const item of drawn.items) {
      expect(item.options).toEqual(LIKERT_OPTIONS);
    }
  });

  it("gives every personality item a zero-marks shape", () => {
    for (const item of PERSONALITY_BANK.items) {
      expect(item.correctOptions, item.id).toEqual([]);
      expect(item.traitKey, item.id).toMatch(/^[OCEAS][+-]$/);
    }
  });
});

// --- Selection ------------------------------------------------------------

describe("drawPaper is deterministic in its seed", () => {
  it("gives the same paper for the same seed", () => {
    // What makes "every candidate for this role sits the same test" true.
    // The seed is the template id, so a recruiter's preview and the
    // candidate's paper are the same paper, and a refresh cannot reroll it.
    const a = drawPaper(ENGLISH_BANK, "template-1");
    const b = drawPaper(ENGLISH_BANK, "template-1");
    expect(a.items.map((i) => i.id)).toEqual(b.items.map((i) => i.id));
    expect(a.items.map((i) => i.options)).toEqual(b.items.map((i) => i.options));
  });

  it("gives a different paper for a different seed", () => {
    // What stops one leaked paper being every company's paper.
    const a = drawPaper(ENGLISH_BANK, "template-1");
    const b = drawPaper(ENGLISH_BANK, "template-2");
    expect(a.items.map((i) => i.id)).not.toEqual(b.items.map((i) => i.id));
  });

  it("honours the per-category quotas", () => {
    const drawn = drawPaper(ENGLISH_BANK, "t");
    const counts = new Map<string, number>();
    for (const item of drawn.items) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    for (const [category, wanted] of Object.entries(ENGLISH_BLUEPRINT)) {
      expect(counts.get(category), category).toBe(wanted);
    }
  });

  it("keeps a category's items together rather than shuffling the whole paper", () => {
    // A candidate who context-switches on every question is being measured
    // on task-switching rather than on the thing being tested.
    const drawn = drawPaper(ENGLISH_BANK, "t");
    const firstIndexOf = new Map<string, number>();
    const lastIndexOf = new Map<string, number>();
    drawn.items.forEach((item, i) => {
      if (!firstIndexOf.has(item.category)) firstIndexOf.set(item.category, i);
      lastIndexOf.set(item.category, i);
    });
    for (const category of firstIndexOf.keys()) {
      const span = lastIndexOf.get(category)! - firstIndexOf.get(category)! + 1;
      const count = drawn.items.filter((i) => i.category === category).length;
      expect(span, category).toBe(count);
    }
  });

  it("reports a shortfall instead of throwing when a category is short", () => {
    // A thin bank is a content problem for us, not a reason to show a
    // candidate a failure page on a test they were invited to.
    const thin: Bank = {
      version: "t-1",
      blueprint: { ONLY: 5 },
      items: [mcq("A", "ONLY"), mcq("B", "ONLY")],
    };
    const drawn = drawPaper(thin, "s");
    expect(drawn.items.length).toBe(2);
    expect(drawn.shortfalls).toEqual([{ category: "ONLY", missing: 3 }]);
  });
});

describe("option shuffling", () => {
  it("remaps the answer key to the shuffled positions", () => {
    // The property that matters: whatever position the key lands in, the
    // option text it points at is still the right one.
    const bank: Bank = {
      version: "k-1",
      blueprint: { C: 1 },
      items: [
        {
          ...mcq("K1", "C", 0),
          options: ["RIGHT", "wrong1", "wrong2", "wrong3"],
          correctOptions: [0],
        },
      ],
    };

    for (const seed of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
      const item = drawPaper(bank, seed).items[0];
      expect(item.correctOptions.length).toBe(1);
      expect(item.options[item.correctOptions[0]]).toBe("RIGHT");
    }
  });

  it("actually moves the key off its authored position across seeds", () => {
    // This is what defends against the mistake the shuffle exists for:
    // authoring a whole bank with every correct answer listed first. If the
    // key never moved, that bank would be a free 100% for anyone who
    // noticed — and no amount of care while editing a 60-item file reliably
    // prevents writing it that way.
    const bank: Bank = {
      version: "k-2",
      blueprint: { C: 1 },
      items: [{ ...mcq("K2", "C", 0) }],
    };
    const positions = new Set(
      ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9", "s10"].map(
        (seed) => drawPaper(bank, seed).items[0].correctOptions[0]
      )
    );
    expect(positions.size).toBeGreaterThan(1);
  });

  it("remaps a multi-answer key completely", () => {
    const bank: Bank = {
      version: "k-3",
      blueprint: { C: 1 },
      items: [
        {
          id: "M1",
          type: "MCQ_MULTI",
          category: "C",
          skill: "s",
          prompt: "p",
          options: ["R1", "R2", "w1", "w2"],
          correctOptions: [0, 1],
        },
      ],
    };
    const item = drawPaper(bank, "seed").items[0];
    expect(item.correctOptions.length).toBe(2);
    expect(item.correctOptions.map((i) => item.options[i]).sort()).toEqual(["R1", "R2"]);
    // Sorted ascending, because autoScoreAnswer compares against the stored
    // array and a reviewer reads it in order.
    expect([...item.correctOptions]).toEqual([...item.correctOptions].sort((a, b) => a - b));
  });
});

describe("validateBank catches the mistakes that matter", () => {
  function bankWith(items: BankItem[], blueprint = { C: 1 }): Bank {
    return { version: "v", blueprint, items };
  }

  it("rejects an option whose text depends on its position", () => {
    // Shuffling an item containing "all of the above" silently corrupts it,
    // so a bank may not contain one at all rather than relying on an author
    // remembering a comment.
    const problems = validateBank(
      bankWith([{ ...mcq("P1", "C"), options: ["a", "b", "c", "All of the above"] }])
    );
    expect(problems.join(" ")).toMatch(/depends on its position/);
  });

  it("rejects a duplicate item id", () => {
    const problems = validateBank(bankWith([mcq("D", "C"), mcq("D", "C")], { C: 2 }));
    expect(problems.join(" ")).toMatch(/Duplicate item id/);
  });

  it("rejects a Likert item carrying an answer key", () => {
    // A Likert item with a key is a scored item wearing a questionnaire's
    // clothes, and would quietly drag personality into the total.
    const problems = validateBank(
      bankWith([
        {
          id: "L1",
          type: "LIKERT_5",
          category: "C",
          skill: "s",
          prompt: "p",
          options: LIKERT_OPTIONS,
          correctOptions: [4],
          traitKey: "C+",
        },
      ])
    );
    expect(problems.join(" ")).toMatch(/must have no answer key/);
  });

  it("rejects a Likert item with no trait key", () => {
    const problems = validateBank(
      bankWith([
        {
          id: "L2",
          type: "LIKERT_5",
          category: "C",
          skill: "s",
          prompt: "p",
          options: LIKERT_OPTIONS,
          correctOptions: [],
        },
      ])
    );
    expect(problems.join(" ")).toMatch(/must declare a traitKey/);
  });

  it("rejects an MCQ with every option marked correct", () => {
    const problems = validateBank(
      bankWith([{ ...mcq("E1", "C"), type: "MCQ_MULTI", correctOptions: [0, 1, 2, 3] }])
    );
    expect(problems.join(" ")).toMatch(/every option is marked correct/i);
  });

  it("rejects an MCQ with no option marked correct", () => {
    const problems = validateBank(bankWith([{ ...mcq("E2", "C"), correctOptions: [] }]));
    expect(problems.join(" ")).toMatch(/no correct option marked/);
  });

  it("rejects a category that has items but is not in the blueprint", () => {
    // Otherwise those items can never be drawn and nobody ever finds out —
    // a whole competency silently absent from every paper.
    const problems = validateBank(bankWith([mcq("O1", "ORPHAN")], { C: 0 }));
    expect(problems.join(" ")).toMatch(/not in the blueprint/);
  });

  it("rejects two identical options on one item", () => {
    const problems = validateBank(
      bankWith([{ ...mcq("S1", "C"), options: ["same", "SAME", "b", "c"] }])
    );
    expect(problems.join(" ")).toMatch(/two options are identical/i);
  });
});

describe("seededShuffle", () => {
  it("is a permutation, not a sample", () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = seededShuffle(input, seededRandom("x"));
    expect(out.length).toBe(input.length);
    expect([...out].sort((a, b) => a - b)).toEqual(input);
  });

  it("does not mutate its input", () => {
    const input = [1, 2, 3, 4];
    seededShuffle(input, seededRandom("y"));
    expect(input).toEqual([1, 2, 3, 4]);
  });
});
