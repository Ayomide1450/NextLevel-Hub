// Fixed item banks: the shape of a banked item, and how a paper is drawn
// from a bank deterministically.
//
// Framework-free (no Prisma, no next/*) so Vitest can pin the selection
// rules under plain Node. The selection rule is the part that matters and
// the part that is easy to get subtly wrong.
//
// --- Why these sections come from a bank and not from a model ---
//
// English, quantitative and personality items are role-independent by
// definition: "which sentence is grammatically correct" is the same question
// whether the job is nursing or Node.js. Generating them per role would mean
// paying an AI call, and accepting an AI failure mode, for content that
// never varies. Curated items are also simply better here — a model writes
// plausible-looking comprehension items with two defensible answers, and a
// candidate loses a mark to a question that was broken rather than hard.
//
// The consequence that matters: after this, NOTHING on the candidate's
// critical path calls an AI provider. A provider outage, a rate limit or an
// exhausted free tier cannot touch somebody sitting a test.
//
// --- Item exposure, stated plainly ---
//
// A fixed bank leaks. Given enough candidates, these items end up posted on
// a forum, and nothing in this file prevents that. Three things make it an
// acceptable trade rather than a hidden flaw:
//
//   1. The paper is drawn from a pool larger than the paper, seeded on the
//      template — so two different roles get materially different papers,
//      and a leaked paper from one company's role is not the paper another
//      company's candidates sit.
//   2. Within one role every candidate gets the IDENTICAL paper, which is
//      what makes comparing them legitimate at all. Randomising per
//      candidate would trade a real fairness property for a marginal
//      exposure gain.
//   3. The aptitude sections are screening signal. The role section — the
//      one the decision rests on — is generated per template and is
//      genuinely unique.
//
// Every item carries a stable `id`. That is the audit handle: "question 4 of
// the English section was EN-RC-007" has to stay answerable months later,
// including after this bank is edited.

export type BankItemType = "MCQ_SINGLE" | "MCQ_MULTI" | "LIKERT_5";

export type BankItem = {
  /**
   * Stable, human-readable, and never reused. Changing an item's wording
   * means a NEW id — otherwise two candidates' reports cite the same id for
   * two different questions and the audit trail is a lie.
   */
  id: string;
  type: BankItemType;
  /** Blueprint quota key — see drawPaper. */
  category: string;
  /** The competency, stored on the question row and shown in the report. */
  skill: string;
  /**
   * Shared stimulus shown above the prompt: a reading passage, a data table,
   * a scenario. Rendered as prose, not as code.
   */
  passage?: string;
  prompt: string;
  options: string[];
  /** Empty for LIKERT_5, which has no correct answer. */
  correctOptions: number[];
  /**
   * Personality items only: which trait this loads on and in which
   * direction. `"C+"` is keyed forward on Conscientiousness, `"C-"` is
   * reverse-keyed. See assessment-personality.ts.
   */
  traitKey?: string;
};

/** How many items of each category a paper must contain. */
export type Blueprint = Record<string, number>;

export type Bank = {
  /** Bumped when items are added or changed, and recorded on the paper. */
  version: string;
  blueprint: Blueprint;
  items: readonly BankItem[];
};

// --- Deterministic selection -------------------------------------------
//
// Seeded rather than random, because the same template must always produce
// the same paper. A recruiter who previews a test and then sends it has to
// be looking at what the candidate will sit, and a candidate who refreshes
// the landing page must not be handed a different paper. Math.random would
// break both.
//
// xmur3 + mulberry32: a tiny, well-known, dependency-free pair. The quality
// bar here is "spreads a string seed evenly over a small pool", not
// cryptographic — nothing secret depends on the sequence being
// unpredictable, since the paper is the same for every candidate on the
// template by design.

function xmur3(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededRandom(seed: string): () => number {
  return mulberry32(xmur3(seed)());
}

/**
 * Fisher-Yates against a seeded generator. Returns a new array — callers
 * pass frozen bank arrays in.
 */
export function seededShuffle<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export type DrawnPaper = {
  bankVersion: string;
  items: BankItem[];
  /**
   * Categories the blueprint asked for and the bank could not fill, with
   * how many were missing.
   *
   * Surfaced rather than thrown. A short bank is a content problem for us to
   * fix, not a reason to refuse to issue a candidate's test — they get a
   * slightly shorter section and the recruiter is told. Throwing here would
   * turn an editing mistake in this file into a candidate seeing a failure
   * page on a test they were invited to.
   */
  shortfalls: Array<{ category: string; missing: number }>;
};

/**
 * Draws one paper from a bank, honouring the blueprint's per-category
 * quotas.
 *
 * Deterministic in `seed`: the same seed and the same bank always give the
 * same items in the same order. Pass the template id, so every candidate on
 * one role sits the identical paper and two different roles do not.
 *
 * Items are shuffled WITHIN each category and the categories are then laid
 * out in blueprint order, rather than the whole paper being shuffled. That
 * keeps a section coherent to sit — all the comprehension items together,
 * all the table-reading items together — instead of making the candidate
 * context-switch on every question, which measures task-switching rather
 * than the thing being tested.
 */
export function drawPaper(bank: Bank, seed: string): DrawnPaper {
  const rand = seededRandom(`${bank.version}:${seed}`);
  const byCategory = new Map<string, BankItem[]>();
  for (const item of bank.items) {
    const list = byCategory.get(item.category);
    if (list) list.push(item);
    else byCategory.set(item.category, [item]);
  }

  const items: BankItem[] = [];
  const shortfalls: Array<{ category: string; missing: number }> = [];

  for (const [category, wanted] of Object.entries(bank.blueprint)) {
    const pool = byCategory.get(category) ?? [];
    const picked = seededShuffle(pool, rand).slice(0, wanted);
    if (picked.length < wanted) {
      shortfalls.push({ category, missing: wanted - picked.length });
    }
    items.push(...picked.map((item) => shuffleOptions(item, rand)));
  }

  return { bankVersion: bank.version, items, shortfalls };
}

/**
 * Shuffles one item's options and remaps its answer key to match.
 *
 * This exists because of a mistake that is extremely easy to make while
 * authoring a bank and invisible once made: writing every item with its
 * correct answer listed first. A bank like that is a free 100% for any
 * candidate who notices, and no amount of care while editing a 60-item file
 * reliably prevents it. Shuffling at draw time means the stored position of
 * a key carries no information at all, so the mistake cannot be made.
 *
 * Two constraints:
 *   - LIKERT_5 options are a SCALE. "Strongly disagree ... strongly agree"
 *     shuffled is not a scale, it is nonsense. Left untouched.
 *   - No item may use an option whose text depends on position ("all of the
 *     above", "both A and B"). validateBank rejects those rather than
 *     relying on an author remembering this comment.
 */
function shuffleOptions(item: BankItem, rand: () => number): BankItem {
  if (item.type === "LIKERT_5") return item;

  const indexed = item.options.map((text, index) => ({ text, index }));
  const shuffled = seededShuffle(indexed, rand);
  const correct = new Set(item.correctOptions);

  return {
    ...item,
    options: shuffled.map((o) => o.text),
    correctOptions: shuffled
      .map((o, newIndex) => (correct.has(o.index) ? newIndex : -1))
      .filter((i) => i >= 0)
      .sort((a, b) => a - b),
  };
}

// Option text that only makes sense in a fixed position. Shuffling an item
// containing one of these silently corrupts it, so a bank may not contain
// them at all.
const POSITIONAL_OPTION_PATTERNS = [
  /\ball of the above\b/i,
  /\bnone of the above\b/i,
  /\bboth of the above\b/i,
  /\b(both|either|neither) [ab] and [ab]\b/i,
  /\boptions? [ab]\b/i,
  /\bthe (first|last|second|third) option\b/i,
];

/**
 * Checks a bank against its own blueprint — that every quota can be filled,
 * that ids are unique, and that every item is internally coherent.
 *
 * Called by a test rather than at runtime. A bank is static content in this
 * repo, so a problem with it is a problem at author time; discovering it on
 * a candidate's screen is too late, and checking it on every request is
 * paying forever for a mistake that can only be made once.
 */
export function validateBank(bank: Bank): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();

  for (const item of bank.items) {
    if (seen.has(item.id)) problems.push(`Duplicate item id "${item.id}"`);
    seen.add(item.id);

    if (!item.prompt.trim()) problems.push(`${item.id}: empty prompt`);
    if (item.options.length < 2) problems.push(`${item.id}: needs at least two options`);
    if (item.options.some((o) => !o.trim())) problems.push(`${item.id}: an option is empty`);
    if (new Set(item.options.map((o) => o.trim().toLowerCase())).size !== item.options.length) {
      problems.push(`${item.id}: two options are identical`);
    }

    if (item.type === "LIKERT_5") {
      // A Likert item with an answer key is a scored item wearing a
      // questionnaire's clothes, and would quietly drag personality into
      // the total.
      if (item.correctOptions.length > 0) problems.push(`${item.id}: Likert items must have no answer key`);
      if (!item.traitKey) problems.push(`${item.id}: Likert items must declare a traitKey`);
    } else {
      if (item.traitKey) problems.push(`${item.id}: only Likert items may carry a traitKey`);
      if (item.correctOptions.length === 0) problems.push(`${item.id}: no correct option marked`);
      if (item.correctOptions.length === item.options.length) {
        problems.push(`${item.id}: every option is marked correct`);
      }
      if (item.correctOptions.some((i) => !Number.isInteger(i) || i < 0 || i >= item.options.length)) {
        problems.push(`${item.id}: an answer key index is outside the options`);
      }
      if (new Set(item.correctOptions).size !== item.correctOptions.length) {
        problems.push(`${item.id}: the answer key repeats an option`);
      }
      if (item.type === "MCQ_SINGLE" && item.correctOptions.length !== 1) {
        problems.push(`${item.id}: MCQ_SINGLE must mark exactly one correct option`);
      }
      for (const option of item.options) {
        if (POSITIONAL_OPTION_PATTERNS.some((p) => p.test(option))) {
          problems.push(
            `${item.id}: option "${option}" depends on its position, which breaks option shuffling`
          );
        }
      }
    }
  }

  const counts = new Map<string, number>();
  for (const item of bank.items) {
    counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
  }
  for (const [category, wanted] of Object.entries(bank.blueprint)) {
    const have = counts.get(category) ?? 0;
    if (have < wanted) {
      problems.push(`Category "${category}" needs ${wanted} items but the bank has ${have}`);
    }
  }
  for (const category of counts.keys()) {
    if (!(category in bank.blueprint)) {
      problems.push(`Category "${category}" has items but is not in the blueprint, so they can never be drawn`);
    }
  }

  return problems;
}

/** Total items a blueprint will produce. */
export function blueprintSize(blueprint: Blueprint): number {
  return Object.values(blueprint).reduce((sum, n) => sum + n, 0);
}
