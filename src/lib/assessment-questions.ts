// Question shape rules: what a valid assessment question is, who owns it,
// and what a candidate is allowed to see of it.
//
// Framework-free on purpose (no Prisma, no next/*) so it runs under plain
// Node in Vitest — these are exactly the rules that must be pinned by tests
// rather than discovered in production, because two of them are security
// properties rather than conveniences.

import {
  POINTS_PER_ITEM,
  isAssessmentItemType,
  isObjectiveItemType,
  isTraitItemType,
  itemTypeNeedsRubric,
  itemTypeUsesOptions,
} from "@/lib/assessment-roles";

/** The full row, answer key included. Never leaves the server as-is. */
export type FullQuestion = {
  id: string;
  order: number;
  section: string;
  type: string;
  prompt: string;
  passage: string | null;
  codeSnippet: string | null;
  language: string | null;
  options: string[];
  correctOptions: number[];
  expectedAnswer: string | null;
  rubric: string | null;
  points: number;
  skill: string | null;
  traitKey: string | null;
  bankItemId: string | null;
};

/**
 * What the candidate's browser receives. Note what is absent:
 * `correctOptions`, `expectedAnswer`, `rubric`, `traitKey` — and `points`.
 */
export type CandidateSafeQuestion = {
  id: string;
  order: number;
  section: string;
  type: string;
  prompt: string;
  passage: string | null;
  codeSnippet: string | null;
  language: string | null;
  options: string[];
};

/**
 * Strips a question down to what the candidate may see.
 *
 * Built as an explicit ALLOWLIST — naming each field that goes out — rather
 * than as a spread with the secrets deleted. The difference is what happens
 * when someone adds a column: a spread-and-delete leaks it to every
 * candidate by default and nothing fails, whereas this simply doesn't carry
 * it until someone decides it should. The answer key to a live test is
 * exactly the kind of thing that must not leak by default.
 *
 * **`points` is deliberately NOT sent, reversing an earlier decision.** The
 * old reasoning was that a candidate is entitled to know what a question is
 * worth. That argument only holds if they ever see a result — and they do
 * not: this product never shows a candidate their marks, because the score
 * is the company's hiring record and releasing it invites an argument about
 * a number the candidate cannot see the marking behind. Given that, per-item
 * marks do no good and two kinds of harm: they imply a self-assessment the
 * candidate will never get, and they publish the test's weighting, which is
 * the company's to keep. The one legitimate use — "spend longer on the
 * 20-mark question" — does not apply when every item is worth the same.
 *
 * **`traitKey` is withheld too**, for a sharper reason. It encodes which
 * trait an item loads on and in which direction, so a candidate holding it
 * could answer every item to manufacture whatever profile they wanted. That
 * is the answer key to the personality section in all but name.
 *
 * `skill` is also gone: on a personality item it IS the trait name, and
 * carving out an exception per section is the kind of conditional that leaks
 * the first time someone adds a section.
 */
export function toCandidateQuestion(q: FullQuestion): CandidateSafeQuestion {
  return {
    id: q.id,
    order: q.order,
    section: q.section,
    type: q.type,
    prompt: q.prompt,
    passage: q.passage,
    codeSnippet: q.codeSnippet,
    language: q.language,
    options: q.options,
  };
}

export function toCandidateQuestions(questions: FullQuestion[]): CandidateSafeQuestion[] {
  return questions.map(toCandidateQuestion);
}

/**
 * Enforces that a question belongs to EITHER a template or one candidate's
 * assessment, never both and never neither.
 *
 * Prisma cannot express a CHECK constraint, so this is the constraint — the
 * same arrangement, and the same reasoning, as InterviewSession's
 * userId/externalCandidateId pair (see interview-actor.ts). A question owned
 * by both would be edited through the template while a candidate was sitting
 * it; a question owned by neither is unreachable and unscoreable.
 *
 * Throws rather than returning a boolean: every caller is a write path, and
 * there is no sensible way to continue.
 */
export function assertExactlyOneOwner(args: {
  templateId?: string | null;
  assessmentId?: string | null;
}): void {
  const hasTemplate = Boolean(args.templateId);
  const hasAssessment = Boolean(args.assessmentId);

  if (hasTemplate && hasAssessment) {
    throw new Error(
      "AssessmentQuestion cannot belong to both a template and an assessment — see assessment-questions.ts"
    );
  }
  if (!hasTemplate && !hasAssessment) {
    throw new Error(
      "AssessmentQuestion must belong to either a template or an assessment — see assessment-questions.ts"
    );
  }
}

export type QuestionValidationResult = { ok: true } | { ok: false; reason: string };

// Four options for every MCQ. Not arbitrary: two is a coin flip, three
// leaves an obvious odd one out, and five or more is reading comprehension
// wearing a multiple choice costume. Fixing it also means the AI cannot pad
// a question it found hard with extra noise.
export const MCQ_OPTION_COUNT = 4;

// The personality scale's point count. Five with a true midpoint — see
// LIKERT_OPTIONS in assessment-bank-personality.ts for why an odd number.
export const LIKERT_POINT_COUNT = 5;

const MAX_PROMPT_CHARS = 2_000;
const MAX_SNIPPET_CHARS = 4_000;

/**
 * Whether one question is internally coherent enough to put in front of a
 * candidate.
 *
 * Run against AI output before it is persisted, and against recruiter edits
 * before they are saved. The failure this exists to prevent is specific and
 * has one obvious shape: a generated MCQ with no correct option marked, or
 * with every option marked, which is unanswerable and unscoreable and would
 * silently cost a real candidate real marks.
 */
export function validateQuestion(q: {
  type: string;
  prompt: string;
  codeSnippet?: string | null;
  options?: string[] | null;
  correctOptions?: number[] | null;
  rubric?: string | null;
  points?: number | null;
  traitKey?: string | null;
}): QuestionValidationResult {
  if (!isAssessmentItemType(q.type)) return { ok: false, reason: `Unknown item type "${q.type}"` };

  const prompt = (q.prompt ?? "").trim();
  if (!prompt) return { ok: false, reason: "Question text is empty" };
  if (prompt.length > MAX_PROMPT_CHARS) {
    return { ok: false, reason: `Question text is longer than ${MAX_PROMPT_CHARS} characters` };
  }

  const snippet = (q.codeSnippet ?? "").trim();
  if (snippet.length > MAX_SNIPPET_CHARS) {
    return { ok: false, reason: `Code snippet is longer than ${MAX_SNIPPET_CHARS} characters` };
  }
  // A spot-the-bug question with no code is not a spot-the-bug question.
  if (q.type === "CODE_SPOT_BUG" && !snippet) {
    return { ok: false, reason: "Spot-the-bug questions must include a code snippet" };
  }

  const options = (q.options ?? []).map((o) => (o ?? "").trim());
  const correct = q.correctOptions ?? [];

  // Trait items are checked on their own terms and then returned early.
  // Running them through the MCQ rules below would demand an answer key for
  // a question that has nothing to be right about — and, worse, would pass
  // if someone ever gave one, quietly turning a work-style statement into a
  // marked item.
  if (isTraitItemType(q.type)) {
    const traitKey = (q.traitKey ?? "").trim();
    if (!/^[OCEAS][+-]$/.test(traitKey)) {
      return {
        ok: false,
        reason: `Work-style statements need a trait key like "C+" or "C-", got "${traitKey}"`,
      };
    }
    if (options.length !== LIKERT_POINT_COUNT) {
      return { ok: false, reason: `Work-style statements need exactly ${LIKERT_POINT_COUNT} scale points` };
    }
    if (options.some((o) => !o)) return { ok: false, reason: "One of the scale points is empty" };
    if (correct.length > 0) {
      return { ok: false, reason: "Work-style statements must not have a correct answer" };
    }
    if ((q.rubric ?? "").trim()) {
      return { ok: false, reason: "Work-style statements are not marked, so they must not carry a rubric" };
    }
    // Zero, not POINTS_PER_ITEM. A trait item carrying marks is exactly the
    // bug this whole separation exists to prevent, and the one place it
    // could be introduced is a hand-written row.
    const points = q.points ?? 0;
    if (points !== 0) {
      return { ok: false, reason: "Work-style statements must be worth 0 marks" };
    }
    return { ok: true };
  }

  if (q.traitKey) {
    return { ok: false, reason: "Only work-style statements may carry a trait key" };
  }

  if (itemTypeUsesOptions(q.type)) {
    if (options.length !== MCQ_OPTION_COUNT) {
      return { ok: false, reason: `Expected exactly ${MCQ_OPTION_COUNT} options, got ${options.length}` };
    }
    if (options.some((o) => !o)) return { ok: false, reason: "One of the options is empty" };
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) {
      return { ok: false, reason: "Two options are identical" };
    }
    if (correct.some((i) => !Number.isInteger(i) || i < 0 || i >= options.length)) {
      return { ok: false, reason: "An answer key index is outside the options" };
    }
    if (new Set(correct).size !== correct.length) {
      return { ok: false, reason: "The answer key repeats an option" };
    }
    // The unanswerable cases, in both directions.
    if (correct.length === 0) return { ok: false, reason: "No correct option is marked" };
    if (correct.length === options.length) {
      return { ok: false, reason: "Every option is marked correct, so the question tests nothing" };
    }
    if (q.type !== "MCQ_MULTI" && correct.length !== 1) {
      return { ok: false, reason: "Single-answer questions must mark exactly one correct option" };
    }
  } else if (options.length > 0) {
    return { ok: false, reason: `${q.type} questions must not carry options` };
  }

  // Free text with no rubric cannot be scored consistently, and a score
  // nobody can account for is the thing this whole feature has to avoid.
  if (itemTypeNeedsRubric(q.type) && !(q.rubric ?? "").trim()) {
    return { ok: false, reason: "Written-answer questions need a scoring rubric" };
  }

  const points = q.points ?? POINTS_PER_ITEM;
  if (!Number.isInteger(points) || points <= 0 || points > 100) {
    return { ok: false, reason: "Points must be a whole number between 1 and 100" };
  }

  return { ok: true };
}

/**
 * Validates a whole generated/edited set, returning every problem rather
 * than the first — a recruiter fixing a generated test should see all of it
 * at once, and an AI retry should know everything that was wrong.
 */
export function validateQuestionSet(
  questions: Array<Parameters<typeof validateQuestion>[0]>
): { ok: boolean; problems: Array<{ index: number; reason: string }> } {
  const problems: Array<{ index: number; reason: string }> = [];

  if (questions.length === 0) problems.push({ index: -1, reason: "The test has no questions" });

  questions.forEach((q, index) => {
    const result = validateQuestion(q);
    if (!result.ok) problems.push({ index, reason: result.reason });
  });

  return { ok: problems.length === 0, problems };
}

/**
 * Whether this question's answer can be marked without a human or a model.
 * Re-exported through here so scoring code has one import for everything
 * about a question.
 */
export function isAutoScorable(type: string): boolean {
  return isObjectiveItemType(type);
}
