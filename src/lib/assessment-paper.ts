// Assembling one candidate's paper: the fixed-bank sections plus the
// AI-generated role questions, in sitting order.
//
// Framework-free so Vitest can pin it under plain Node. This is the join
// between assessment-sections.ts (the plan), the three banks (the fixed
// content), and the role questions a recruiter reviewed and approved.
//
// --- Where the seed comes from, and why it matters ---
//
// The bank sections are drawn with the TEMPLATE id as the seed, never the
// candidate's or the assessment's. Two consequences, both intended:
//
//   * Every candidate for one role sits the identical paper. That is what
//     makes comparing their scores legitimate at all — "each applicant got
//     different questions" is not a comparison, and it is indefensible if a
//     rejection is ever challenged.
//
//   * Two different roles get materially different papers, because the
//     seeds differ. So a leaked paper from one company's listing is not the
//     paper another company's candidates sit.
//
// A recruiter previewing a template therefore sees exactly what will be
// sent, and a candidate refreshing the landing page cannot reroll their
// questions.

import { drawPaper, type BankItem } from "@/lib/assessment-bank";
import { ENGLISH_BANK } from "@/lib/assessment-bank-english";
import { QUANTITATIVE_BANK } from "@/lib/assessment-bank-quantitative";
import { PERSONALITY_BANK } from "@/lib/assessment-bank-personality";
import { POINTS_PER_ITEM, isTraitItemType } from "@/lib/assessment-roles";
import {
  type AssessmentSectionValue,
  type SectionPlanEntry,
} from "@/lib/assessment-sections";

/** A question row ready to be created, for either a template or an assessment. */
export type PaperQuestion = {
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

/** The role questions as they sit on the reviewed template. */
export type RoleQuestionSource = {
  order: number;
  type: string;
  prompt: string;
  codeSnippet: string | null;
  language: string | null;
  options: string[];
  correctOptions: number[];
  expectedAnswer: string | null;
  rubric: string | null;
  points: number;
  skill: string | null;
};

const BANKS: Partial<Record<AssessmentSectionValue, typeof ENGLISH_BANK>> = {
  ENGLISH: ENGLISH_BANK,
  QUANTITATIVE: QUANTITATIVE_BANK,
  PERSONALITY: PERSONALITY_BANK,
};

function bankItemToQuestion(
  item: BankItem,
  section: AssessmentSectionValue,
  order: number
): PaperQuestion {
  const trait = isTraitItemType(item.type);
  return {
    order,
    section,
    type: item.type,
    prompt: item.prompt,
    passage: item.passage ?? null,
    codeSnippet: null,
    language: null,
    options: [...item.options],
    correctOptions: [...item.correctOptions],
    expectedAnswer: null,
    rubric: null,
    // Zero for trait items, not POINTS_PER_ITEM. This is the single place a
    // personality item could pick up marks, and validateQuestion rejects a
    // trait item with any — so the two checks agree rather than one of them
    // silently winning.
    points: trait ? 0 : POINTS_PER_ITEM,
    skill: item.skill,
    traitKey: item.traitKey ?? null,
    bankItemId: item.id,
  };
}

export type BuiltPaper = {
  questions: PaperQuestion[];
  /**
   * Sections the plan asked for that produced fewer items than planned,
   * with why.
   *
   * Carried out rather than thrown, for the reason drawPaper gives: a short
   * bank, or a template whose role questions were never generated, is our
   * problem to fix and not a reason to show a candidate an error page on a
   * test they were invited to. The caller logs it and the recruiter's list
   * surfaces it.
   */
  warnings: string[];
};

/**
 * Builds the full battery in sitting order.
 *
 * `order` is global and 1-based across the whole paper rather than restarting
 * per section, because `@@unique([assessmentId, order])` is global and
 * because the report renders one numbered list. The section each question
 * belongs to is carried on the row.
 */
export function buildBatteryQuestions(args: {
  plan: readonly SectionPlanEntry[];
  /** Reviewed role questions from the template. Copied, never referenced. */
  roleQuestions: readonly RoleQuestionSource[];
  /** Template id — see the module comment on why it is this and not the candidate. */
  seed: string;
}): BuiltPaper {
  const questions: PaperQuestion[] = [];
  const warnings: string[] = [];
  let order = 1;

  for (const entry of args.plan) {
    if (entry.section === "ROLE") {
      const role = [...args.roleQuestions].sort((a, b) => a.order - b.order);
      if (role.length === 0) {
        warnings.push("The role section has no questions — the template was never generated or was emptied.");
      }
      for (const q of role) {
        questions.push({
          order: order++,
          section: "ROLE",
          type: q.type,
          prompt: q.prompt,
          passage: null,
          codeSnippet: q.codeSnippet,
          language: q.language,
          options: [...q.options],
          correctOptions: [...q.correctOptions],
          expectedAnswer: q.expectedAnswer,
          rubric: q.rubric,
          points: q.points,
          skill: q.skill,
          traitKey: null,
          bankItemId: null,
        });
      }
      continue;
    }

    const bank = BANKS[entry.section];
    if (!bank) {
      warnings.push(`No bank is registered for the ${entry.section} section, so it was skipped.`);
      continue;
    }

    const drawn = drawPaper(bank, args.seed);
    for (const shortfall of drawn.shortfalls) {
      warnings.push(
        `${entry.section}: the ${shortfall.category} category is ${shortfall.missing} item(s) short of its blueprint.`
      );
    }
    for (const item of drawn.items) {
      questions.push(bankItemToQuestion(item, entry.section, order++));
    }
  }

  return { questions, warnings };
}

/**
 * The marks available on a built paper.
 *
 * Sums `points`, which is zero on every trait item — so this is the scored
 * total by construction rather than by remembering to filter. Deliberately
 * NOT `questions.length * POINTS_PER_ITEM`: that version counts the 30
 * personality items into the maximum and makes every candidate's percentage
 * look like a disaster.
 */
export function paperMaxScore(questions: readonly PaperQuestion[]): number {
  return questions.reduce((sum, q) => sum + q.points, 0);
}
