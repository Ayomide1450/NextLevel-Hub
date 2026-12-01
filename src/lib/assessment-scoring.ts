// Turns answers into marks, in three clearly separated layers.
//
//   1. AUTO — deterministic, from the stored answer key. MCQ and
//      spot-the-bug. No model involved, identical every time it runs.
//   2. AI SUGGESTION — a number and a reason for a written answer, against
//      the question's own rubric. Rendered as a suggestion and never summed
//      into a total on its own.
//   3. OVERRIDE — a reviewer disagreeing with either, recorded with their
//      name against it.
//
// The layers are separate columns rather than one overwritten `score`
// because the question "how did this candidate end up with 48?" has to stay
// answerable months later, including when the answer is "the model said 6
// and the reviewer made it 9". A single mutable score column cannot answer
// it.
//
// The math here is pure and framework-free so it runs under plain Node in
// Vitest. The AI call is the only exception and lives at the bottom, behind
// its own function.

import { generateJson } from "@/lib/ai";
import { isAutoScorable } from "@/lib/assessment-questions";
import { POINTS_PER_ITEM, isTraitItemType } from "@/lib/assessment-roles";

/**
 * Drops personality items before anything in this module touches them.
 *
 * Belt and braces: callers already pass only scored sections, and this
 * filters again. The duplication is deliberate, because of a specific trap
 * in the code below — `question.points > 0 ? question.points :
 * POINTS_PER_ITEM` appears in both clampPoints and summarizeAssessmentScore,
 * and a trait item is stored with `points: 0`. So a personality item that
 * reached either one would not merely be counted; it would be counted as
 * worth ten marks, silently inflating every maximum by 300 and turning a
 * work-style questionnaire into most of the test's weight.
 *
 * One filter at the entry point is cheaper than making that fallback
 * conditional in two places and hoping the third place remembers.
 */
export function scoredQuestionsOnly(questions: readonly ScorableQuestion[]): ScorableQuestion[] {
  return questions.filter((q) => !isTraitItemType(q.type));
}

export type ScorableQuestion = {
  id: string;
  order: number;
  type: string;
  prompt: string;
  options: string[];
  correctOptions: number[];
  expectedAnswer: string | null;
  rubric: string | null;
  points: number;
  skill: string | null;
};

export type ScorableAnswer = {
  questionId: string;
  responseText: string | null;
  selectedOptions: number[];
  autoCorrect?: boolean | null;
  pointsAwarded?: number | null;
  aiScore?: number | null;
  aiNotes?: string | null;
  overrideScore?: number | null;
};

export type AutoScoreResult = {
  /** Null when the item type has no machine-checkable answer. Never means "wrong". */
  autoCorrect: boolean | null;
  /** Null for the same reason. */
  pointsAwarded: number | null;
};

/**
 * Marks one answer against its key.
 *
 * Returns nulls rather than zeros for subjective items, and the distinction
 * is load-bearing all the way to the recruiter's screen: a zero means the
 * candidate got it wrong, a null means nothing has judged it yet. Collapsing
 * the two would show an unreviewed written answer as a failed one.
 */
export function autoScoreAnswer(question: ScorableQuestion, answer: ScorableAnswer | null): AutoScoreResult {
  if (!isAutoScorable(question.type)) return { autoCorrect: null, pointsAwarded: null };

  const points = question.points > 0 ? question.points : POINTS_PER_ITEM;
  const correct = [...new Set(question.correctOptions)].filter(
    (i) => Number.isInteger(i) && i >= 0 && i < question.options.length
  );

  // A key with nothing marked correct cannot mark anything. validateQuestion
  // rejects this before a question is ever saved, so reaching here means a
  // row was written some other way — treat it as unscoreable rather than
  // failing the candidate on a broken question.
  if (correct.length === 0) return { autoCorrect: null, pointsAwarded: null };

  const selected = [...new Set(answer?.selectedOptions ?? [])].filter(
    (i) => Number.isInteger(i) && i >= 0 && i < question.options.length
  );

  // Unanswered is wrong, not unscoreable: the candidate was shown it and the
  // timer ran. Zero with autoCorrect false is the honest record.
  if (selected.length === 0) return { autoCorrect: false, pointsAwarded: 0 };

  if (question.type !== "MCQ_MULTI") {
    const isCorrect = selected.length === 1 && correct.includes(selected[0]);
    return { autoCorrect: isCorrect, pointsAwarded: isCorrect ? points : 0 };
  }

  // Partial credit for select-all, with a penalty for wrong picks.
  //
  // Proportion right MINUS proportion wrong, floored at zero. The penalty is
  // the whole point: credit for correct picks alone makes "select every
  // option" a perfect score, which turns the question into a free mark. The
  // floor at zero is equally deliberate — negative marking punishes a guess
  // harder than a blank, which pushes candidates to leave things empty and
  // measures risk appetite instead of knowledge.
  const incorrectCount = question.options.length - correct.length;
  const correctSelected = selected.filter((i) => correct.includes(i)).length;
  const incorrectSelected = selected.length - correctSelected;

  const ratio =
    correctSelected / correct.length - (incorrectCount > 0 ? incorrectSelected / incorrectCount : 0);
  const awarded = Math.round(Math.max(0, ratio) * points);

  return { autoCorrect: correctSelected === correct.length && incorrectSelected === 0, pointsAwarded: awarded };
}

/**
 * The marks that actually count for one answer, and where they came from.
 *
 * Precedence is override → auto → AI suggestion. The AI comes LAST on
 * purpose: it is the only one of the three that nothing has verified, so it
 * fills a gap rather than competing with a real result.
 */
export function resolveAnswerPoints(
  question: ScorableQuestion,
  answer: ScorableAnswer | null
): { points: number | null; source: "OVERRIDE" | "AUTO" | "AI" | "UNSCORED" } {
  if (!answer) return { points: null, source: "UNSCORED" };

  if (answer.overrideScore !== null && answer.overrideScore !== undefined) {
    return { points: clampPoints(answer.overrideScore, question), source: "OVERRIDE" };
  }
  if (answer.pointsAwarded !== null && answer.pointsAwarded !== undefined) {
    return { points: clampPoints(answer.pointsAwarded, question), source: "AUTO" };
  }
  if (answer.aiScore !== null && answer.aiScore !== undefined) {
    return { points: clampPoints(answer.aiScore, question), source: "AI" };
  }
  return { points: null, source: "UNSCORED" };
}

/**
 * Keeps any score inside the question's own ceiling. Applied to overrides
 * too — a typo in the reviewer's box must not produce 90/10 and a total
 * above the maximum, which would make every comparison between candidates
 * meaningless.
 */
function clampPoints(value: number, question: ScorableQuestion): number {
  const max = question.points > 0 ? question.points : POINTS_PER_ITEM;
  if (!Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.round(value)));
}

export type SkillBreakdown = {
  skill: string;
  earned: number;
  available: number;
  /** Null when nothing in this competency has been scored yet. */
  percent: number | null;
};

export type AssessmentScoreSummary = {
  /** Deterministic marks only — what the machine is prepared to stand behind. */
  autoPoints: number;
  autoAvailable: number;
  /** Every layer resolved, including AI suggestions. The recruiter's starting number. */
  resolvedPoints: number;
  maxPoints: number;
  /** 0–100, from resolvedPoints. Null when nothing is scored at all. */
  percent: number | null;
  /** Questions with no mark from any layer — what the reviewer still has to do. */
  unscoredCount: number;
  /** Questions the candidate never answered. */
  unansweredCount: number;
  /** Per-competency, which is what makes a score explainable to a candidate. */
  skills: SkillBreakdown[];
};

/**
 * Rolls a whole assessment up.
 *
 * `resolvedPoints` is explicitly NOT written to CandidateAssessment.score —
 * it is the number the reviewer is shown as a starting point, and `score` is
 * only set when a human saves their review. The two being different columns
 * is what keeps "scored by a machine" and "scored by a person" from becoming
 * indistinguishable in the record.
 */
export function summarizeAssessmentScore(
  allQuestions: ScorableQuestion[],
  answers: ScorableAnswer[]
): AssessmentScoreSummary {
  // Personality items are removed here, not by the caller. See
  // scoredQuestionsOnly for why this module does not trust its input.
  const questions = scoredQuestionsOnly(allQuestions);
  const byQuestion = new Map(answers.map((a) => [a.questionId, a]));

  let autoPoints = 0;
  let autoAvailable = 0;
  let resolvedPoints = 0;
  let maxPoints = 0;
  let unscoredCount = 0;
  let unansweredCount = 0;

  const skillTotals = new Map<string, { earned: number; available: number; scored: boolean }>();

  for (const question of questions) {
    const max = question.points > 0 ? question.points : POINTS_PER_ITEM;
    maxPoints += max;

    const answer = byQuestion.get(question.id) ?? null;
    const answered =
      Boolean(answer) &&
      ((answer!.selectedOptions ?? []).length > 0 || Boolean((answer!.responseText ?? "").trim()));
    if (!answered) unansweredCount++;

    if (isAutoScorable(question.type)) {
      autoAvailable += max;
      autoPoints += answer?.pointsAwarded ?? 0;
    }

    const resolved = resolveAnswerPoints(question, answer);
    if (resolved.points === null) unscoredCount++;
    else resolvedPoints += resolved.points;

    const skill = (question.skill ?? "Unspecified").trim() || "Unspecified";
    const entry = skillTotals.get(skill) ?? { earned: 0, available: 0, scored: false };
    entry.available += max;
    entry.earned += resolved.points ?? 0;
    if (resolved.points !== null) entry.scored = true;
    skillTotals.set(skill, entry);
  }

  const skills: SkillBreakdown[] = [...skillTotals.entries()]
    .map(([skill, t]) => ({
      skill,
      earned: t.earned,
      available: t.available,
      percent: t.scored && t.available > 0 ? Math.round((t.earned / t.available) * 100) : null,
    }))
    .sort((a, b) => a.skill.localeCompare(b.skill));

  return {
    autoPoints,
    autoAvailable,
    resolvedPoints,
    maxPoints,
    percent:
      maxPoints > 0 && unscoredCount < questions.length
        ? Math.round((resolvedPoints / maxPoints) * 100)
        : null,
    unscoredCount,
    unansweredCount,
    skills,
  };
}

// --- The AI suggestion layer ---

export type RubricSuggestion = {
  questionId: string;
  score: number;
  notes: string;
};

type RawSuggestion = { questionId?: unknown; score?: unknown; notes?: unknown };

// Scored in one request rather than one per question: a 7-question test with
// 3 written answers is 3 provider calls per candidate otherwise, and the
// rubric scores are independent enough that batching costs nothing in
// quality while cutting the failure surface to a single call.
const MAX_ANSWER_CHARS = 4_000;

/**
 * Exported for tests. The one hard requirement on this string is covered by
 * assessment-scoring.test.ts: it MUST contain the literal word "json".
 *
 * Groq — the primary provider in the fallback chain — rejects a request with
 * `response_format: json_object` outright (HTTP 400) unless the word appears
 * somewhere in the messages. This was caught in a real browser run, where
 * every rubric suggestion silently came back empty: the failure is a 400 on
 * the provider, suggestRubricScores is deliberately fire-and-forget, so the
 * only visible symptom was an assessment where the written answers never got
 * an AI suggestion. Nothing in the type system or the unit tests would have
 * caught it, hence the explicit test.
 */
export function buildRubricPrompt(): string {
  return `You are marking a candidate's written answers on a hiring assessment, against the rubric the hiring team wrote for each question. Respond with JSON only.

Your output is a SUGGESTION shown to a human reviewer who makes the real decision. Be useful to them: a number, and a short reason naming what the answer did and did not contain.

RULES
- Score ONLY against the rubric you are given. Not against your own idea of a good answer, and not against how well-written it is.
- Award marks for substance. Do not reward length, confidence, or polish, and do not penalise brief answers that are correct, informal phrasing, or non-native English. Spelling and grammar are not the competency being tested unless the rubric says they are.
- An empty or irrelevant answer scores 0.
- An answer that disagrees with the rubric's model answer but is genuinely correct for a reason it gives should score well. Say so in your notes.
- Never infer anything about the candidate beyond what the answer shows. No guesses about their background, seniority, or whether they wrote it themselves.
- Keep notes under 50 words, factual, and addressed to the reviewer.

Return ONLY this JSON object: {"suggestions":[{"questionId":"<id>","score":<integer>,"notes":"<short reason>"}]}
Include one entry for every question you were given, and never exceed that question's maximum marks.`;
}

/**
 * Asks the model to mark the written answers against their rubrics.
 *
 * Returns suggestions for whatever it could mark and silently omits the
 * rest. Failure here is NOT an error the caller should surface as a broken
 * submission: the candidate has finished and their answers are saved, and a
 * recruiter marking three written answers by hand is the normal fallback,
 * not a degraded state. The caller logs and carries on.
 */
export async function suggestRubricScores(
  questions: ScorableQuestion[],
  answers: ScorableAnswer[]
): Promise<RubricSuggestion[]> {
  const byQuestion = new Map(answers.map((a) => [a.questionId, a]));

  // NOT simply `!isAutoScorable(q.type)`. A personality item is not
  // auto-scorable either, so that predicate alone would hand all thirty
  // work-style statements to the rubric marker — which would both produce
  // scores for a section that must never have any, and pay for a model call
  // to mark "I check my work carefully" against a rubric that does not
  // exist. scoredQuestionsOnly removes them first.
  const subjective = scoredQuestionsOnly(questions).filter((q) => !isAutoScorable(q.type));
  const payload = subjective
    .map((q) => {
      const response = (byQuestion.get(q.id)?.responseText ?? "").trim();
      return {
        questionId: q.id,
        maxMarks: q.points > 0 ? q.points : POINTS_PER_ITEM,
        question: q.prompt,
        rubric: q.rubric ?? "No rubric was provided. Score only on whether the answer addresses the question.",
        modelAnswer: q.expectedAnswer ?? null,
        candidateAnswer: response.slice(0, MAX_ANSWER_CHARS),
      };
    })
    // An unanswered written question needs no model call to score zero, and
    // asking the model to mark an empty string invites it to invent a
    // reason. autoScoreAnswer's reasoning, applied here.
    .filter((p) => p.candidateAnswer.length > 0);

  if (payload.length === 0) return [];

  const raw = await generateJson<{ suggestions?: unknown }>([
    { role: "system", content: buildRubricPrompt() },
    { role: "user", content: JSON.stringify({ questions: payload }, null, 2) },
  ]);

  const list = Array.isArray(raw?.suggestions) ? raw.suggestions : [];
  const maxById = new Map(payload.map((p) => [p.questionId, p.maxMarks]));

  return list
    .map((item): RubricSuggestion | null => {
      const s = item as RawSuggestion;
      const questionId = typeof s.questionId === "string" ? s.questionId : null;
      if (!questionId || !maxById.has(questionId)) return null;

      const max = maxById.get(questionId)!;
      const score = typeof s.score === "number" && Number.isFinite(s.score) ? s.score : null;
      if (score === null) return null;

      return {
        questionId,
        // Clamped, not trusted. A model returning 15 out of 10 would push a
        // candidate's total above the maximum and break every comparison.
        score: Math.min(max, Math.max(0, Math.round(score))),
        notes: typeof s.notes === "string" ? s.notes.trim().slice(0, 500) : "",
      };
    })
    .filter((s): s is RubricSuggestion => s !== null);
}
