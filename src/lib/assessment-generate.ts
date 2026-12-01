// Writes a role-specific assessment from a job title and a job description.
//
// Goes through src/lib/ai.ts's generateJson like every other AI feature in
// this app — this is text in, structured text out, so it fits that interface
// exactly and gets the Groq→Gemini→OpenRouter→Mistral fallback for free. (The
// realtime interview socket is the one sanctioned exception to that rule and
// this is not it.)
//
// --- What this module refuses to do ---
//
// Generation produces a DRAFT. It never sends, never publishes, and the
// template it writes is marked unreviewed until a human opens it. The whole
// authoring model is "AI writes, recruiter approves", because the output of
// this file is put in front of a stranger whose job application depends on
// it, and a model having an off day must not be able to reach them
// unsupervised.
//
// It also cannot choose the shape of the test. The item mix and the
// competency list come from assessment-roles.ts and are passed in as hard
// constraints; the model fills them in. That is what stops a sales
// assessment growing a coding question because the job description happened
// to mention Salesforce.

import { generateJson } from "@/lib/ai";
import {
  POINTS_PER_ITEM,
  getRoleFamily,
  itemTypeUsesCode,
  itemTypeUsesOptions,
  questionCountFor,
  type AssessmentRoleFamily,
} from "@/lib/assessment-roles";
import { MCQ_OPTION_COUNT, validateQuestionSet } from "@/lib/assessment-questions";

export type GeneratedQuestion = {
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

export type GenerateAssessmentInput = {
  roleTitle: string;
  jobDescription: string;
  experienceLevel?: string | null;
  /** "EASY" | "MEDIUM" | "HARD" as used by InterviewInvite.difficulty. */
  difficulty?: string | null;
  roleFamily: string;
};

export type GenerateAssessmentResult = {
  title: string;
  instructions: string;
  questions: GeneratedQuestion[];
};

// Truncated before it reaches the prompt. A pasted job description is
// user-supplied and occasionally enormous (an entire careers page), and the
// useful signal is in the first couple of thousand characters — the same cap
// and the same reasoning as the crawl pipeline's markdown ceiling.
const MAX_JD_CHARS = 6_000;

// One retry, with the validation failures fed back as a correction. Not a
// loop: if the model has produced an unanswerable MCQ twice, a third attempt
// is burning a provider quota on the same mistake, and the recruiter is
// better served by an honest error than by a long wait.
const MAX_ATTEMPTS = 2;

function difficultyGuidance(difficulty: string | null | undefined, experienceLevel: string | null | undefined): string {
  const level = (experienceLevel ?? "").trim();
  const levelLine = level
    ? `The candidate pool is at "${level}" level — pitch every question at someone at that stage, not at a specialist.`
    : `No experience level was given, so pitch questions at a competent mid-level practitioner.`;

  switch ((difficulty ?? "").toUpperCase()) {
    case "EASY":
      return `${levelLine}\nDifficulty: straightforward. A competent practitioner should get most of these right. The test is screening out people who cannot do the basics, not ranking experts.`;
    case "HARD":
      return `${levelLine}\nDifficulty: demanding. Questions should separate a strong practitioner from an adequate one — but they must still be fair, and solvable from the role's everyday work rather than from trivia.`;
    default:
      return `${levelLine}\nDifficulty: moderate. A competent practitioner should find these fair and finish in the time allowed.`;
  }
}

function itemMixInstructions(family: AssessmentRoleFamily): string {
  return family.itemMix
    .map((entry) => `  - ${entry.count} × ${entry.type}`)
    .join("\n");
}

function buildSystemPrompt(family: AssessmentRoleFamily, input: GenerateAssessmentInput): string {
  const codeLine = family.codeLanguage
    ? `Write any code in ${family.codeLanguage}. Snippets must be self-contained, 8–25 lines, and realistic — the kind of code this team would actually have in its repository.`
    : `This role involves no code. Do not produce code snippets for any question.`;

  return `You are a senior hiring assessor writing a timed, role-specific screening test for a real vacancy. Your output is reviewed by a recruiter before any candidate sees it, and it decides whether real people progress in a hiring process. Accuracy matters more than cleverness.

ROLE: ${input.roleTitle}
ROLE FAMILY: ${family.label} — ${family.hint}

You MUST produce exactly this mix of question types, in this order, and nothing else:
${itemMixInstructions(family)}

Each question must test exactly one of these competencies, and must name it in the "skill" field using these words:
${family.skills.map((s) => `  - ${s}`).join("\n")}

${difficultyGuidance(input.difficulty, input.experienceLevel)}

${codeLine}

RULES FOR EVERY QUESTION TYPE
- MCQ_SINGLE: exactly ${MCQ_OPTION_COUNT} options, exactly ONE correct. The three wrong options must be plausible to someone who half-knows the answer — not obviously absurd, and not secretly also correct.
- MCQ_MULTI: exactly ${MCQ_OPTION_COUNT} options, TWO or THREE correct. Never all four.
- CODE_SPOT_BUG: give a snippet containing exactly ONE real defect, then ${MCQ_OPTION_COUNT} candidate diagnoses of which exactly one is right. The wrong diagnoses must describe things that are genuinely not the bug — never a second real defect, or the question has two correct answers. Put the diagnosis options in "options" and the index of the right one in "correctOptions". Use "expectedAnswer" to explain the defect for the reviewer.
- CODE_SPOT_BUG, CRITICAL: the snippet must contain NO comment that points at, hints at, or draws attention to the defect. No "// bug here", no "// <-- problem", no "// FIXME", no "// note this line", no comment on the offending line that is absent from the others. The snippet must read exactly like ordinary working code a colleague wrote. A comment marking the answer makes the question free, and this has actually happened.
- CODE_SPOT_BUG, CRITICAL: the option you mark correct must describe THE ACTUAL DEFECT in the snippet you wrote, in terms that match the code. Do not write a generic diagnosis that sounds right for this kind of code but does not describe what is wrong with this particular snippet. Re-read your snippet and your answer together before you emit them.
- CODE_WRITE: ask the candidate to write or correct code in an editor. NOTHING EXECUTES THEIR CODE, so never say "make the tests pass", never reference a test runner, and never depend on exact output. Ask for an approach that can be judged by reading it. Put any starter code in "codeSnippet".
- SHORT_TEXT: a few sentences. Put a model answer in "expectedAnswer".
- SCENARIO: a concrete, realistic situation from this role, with enough detail to be answerable. Ask what they would do and why.
- For SHORT_TEXT, CODE_WRITE and SCENARIO you MUST write a "rubric": what a full-marks answer contains, what a half-marks answer is missing, and what scores zero. Be specific enough that two different reviewers would land on a similar number. Every question in this section is worth exactly ${POINTS_PER_ITEM} marks, so write the rubric on a 0-${POINTS_PER_ITEM} scale and state those numbers. Do NOT invent your own scale: a rubric that says "full marks (3)" against a ${POINTS_PER_ITEM}-mark question misleads the reviewer and the AI marker both.

CONTEXT YOU NEED
This is ONE SECTION of a four-part assessment. The candidate also sits a general English section, a quantitative reasoning section, and a work-style questionnaire, all of which are fixed and are NOT your job. Yours is the role-specific part, and it is the only part that is about this job.
Therefore: do not write general reading-comprehension questions, do not write arithmetic or percentage questions, and do not ask anything about the candidate's personality, preferences or working style. Those are covered. Every question you write must require knowledge or judgement specific to ${input.roleTitle}.

FAIRNESS RULES — these are not optional
- Every question must relate to work this role actually does. No puzzles, no riddles, no "guess what I'm thinking", no obscure trivia.
- Never ask about or hint at age, sex, race, nationality, religion, disability, pregnancy, marital status, family plans, politics, or anything else unrelated to doing the job.
- Never require unpaid work of value to anyone — no "design our new landing page", no "write our launch email".
- Never require naming a specific commercial product unless the job description names it as a requirement.
- No question may depend on having attended a particular school, lived in a particular country, or used a particular employer's internal tooling.
- Questions must be answerable without internet access.

OUTPUT
Return ONLY a JSON object of this exact shape:
{
  "title": "short name for this test, e.g. 'Frontend screening — React & CSS'",
  "instructions": "2–4 sentences the candidate reads before the timer starts. Say what the test covers, that it is timed, and that answers save as they go. Plain, calm, no exclamation marks.",
  "questions": [
    {
      "type": "one of the types listed above",
      "prompt": "the question text",
      "codeSnippet": "code, or null",
      "language": "language of the snippet, or null",
      "options": ["option 1", "option 2", "option 3", "option 4"],
      "correctOptions": [0],
      "expectedAnswer": "reference answer for the reviewer, or null",
      "rubric": "how to score a written answer, or null",
      "skill": "one competency from the list above"
    }
  ]
}
Use [] for options and correctOptions on question types that take no options. Never invent a question type. Never return fewer or more questions than the mix specifies.`;
}

type RawGenerated = {
  title?: unknown;
  instructions?: unknown;
  questions?: unknown;
};

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => (typeof v === "string" ? v.trim() : "")).filter((v) => v.length > 0);
}

function asIntArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => (typeof v === "number" ? Math.trunc(v) : Number.NaN))
    .filter((v) => Number.isInteger(v));
}

/**
 * Normalizes one raw AI question into the shape we persist.
 *
 * Deliberately strict about the type and lenient about everything else: a
 * model that returns `options` on a SCENARIO or a stray `codeSnippet` on an
 * MCQ has made a cosmetic mistake that is cheaper to correct here than to
 * reject the whole batch over, whereas a model that invents a question type
 * has produced something nothing downstream can render or score.
 */
function normalizeQuestion(raw: unknown, order: number, family: AssessmentRoleFamily): GeneratedQuestion | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;

  const type = asString(r.type)?.toUpperCase() ?? "";
  const prompt = asString(r.prompt);
  if (!type || !prompt) return null;

  const usesOptions = itemTypeUsesOptions(type);
  const usesCode = itemTypeUsesCode(type);

  return {
    order,
    type,
    prompt,
    codeSnippet: usesCode ? asString(r.codeSnippet) : null,
    language: usesCode ? asString(r.language) ?? family.codeLanguage : null,
    options: usesOptions ? asStringArray(r.options) : [],
    correctOptions: usesOptions ? asIntArray(r.correctOptions) : [],
    expectedAnswer: asString(r.expectedAnswer),
    rubric: asString(r.rubric),
    points: POINTS_PER_ITEM,
    skill: asString(r.skill),
  };
}

/**
 * Checks the generated set has the item mix the family asked for.
 *
 * Separate from validateQuestionSet (which checks each question is
 * internally coherent) because this is the constraint that makes the test
 * comparable across candidates and roles — a set of seven perfectly valid
 * questions in the wrong proportions is still not the test the recruiter
 * chose.
 */
function checkItemMix(
  questions: GeneratedQuestion[],
  family: AssessmentRoleFamily
): string[] {
  const problems: string[] = [];
  const expected = questionCountFor(family);

  if (questions.length !== expected) {
    problems.push(`Expected exactly ${expected} questions, got ${questions.length}.`);
  }

  for (const entry of family.itemMix) {
    const actual = questions.filter((q) => q.type === entry.type).length;
    if (actual !== entry.count) {
      problems.push(`Expected ${entry.count} ${entry.type} question(s), got ${actual}.`);
    }
  }

  return problems;
}

/**
 * Generates a draft assessment for a role.
 *
 * Throws on failure rather than returning a half-built test. The caller is a
 * recruiter pressing "Generate" and watching — an error they can retry is a
 * far better outcome than a template with four questions where the mix says
 * seven, which would quietly go out to candidates as a shorter test than
 * everyone else sat.
 */
export async function generateAssessment(
  input: GenerateAssessmentInput
): Promise<GenerateAssessmentResult> {
  const family = getRoleFamily(input.roleFamily);
  const jd = (input.jobDescription ?? "").slice(0, MAX_JD_CHARS);

  const system = buildSystemPrompt(family, input);
  const userTurn = `Write the test for this vacancy.

ROLE TITLE: ${input.roleTitle}

JOB DESCRIPTION:
${jd || "(none supplied — work from the role title and role family alone, and keep every question squarely within the ordinary duties of that job)"}`;

  let lastProblems: string[] = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const messages = [
      { role: "system" as const, content: system },
      { role: "user" as const, content: userTurn },
    ];

    // The retry carries the previous attempt's faults verbatim. A bare
    // "try again" re-rolls the dice; naming the broken question is the
    // difference between a second attempt and a second guess.
    if (lastProblems.length > 0) {
      messages.push({
        role: "user" as const,
        content: `Your previous attempt was rejected for these reasons. Fix every one of them and return the complete JSON object again:\n${lastProblems
          .map((p) => `- ${p}`)
          .join("\n")}`,
      });
    }

    const raw = await generateJson<RawGenerated>(messages);

    const title = asString(raw?.title) ?? `${family.label} assessment — ${input.roleTitle}`;
    const instructions =
      asString(raw?.instructions) ??
      `This is a timed assessment for the ${input.roleTitle} role. Your answers save as you go, and the timer keeps running once you begin.`;

    const rawQuestions = Array.isArray(raw?.questions) ? raw.questions : [];
    const questions = rawQuestions
      .map((q, i) => normalizeQuestion(q, i + 1, family))
      .filter((q): q is GeneratedQuestion => q !== null)
      // Re-number after dropping anything unusable, so `order` stays a
      // contiguous 1..n — the unique index on (templateId, order) and the
      // candidate's "Question 3 of 7" both depend on it.
      .map((q, i) => ({ ...q, order: i + 1 }));

    const mixProblems = checkItemMix(questions, family);
    const shapeResult = validateQuestionSet(questions);
    const shapeProblems = shapeResult.problems.map((p) =>
      p.index < 0 ? p.reason : `Question ${p.index + 1} (${questions[p.index]?.type ?? "?"}): ${p.reason}`
    );

    lastProblems = [...mixProblems, ...shapeProblems];
    if (lastProblems.length === 0) return { title, instructions, questions };
  }

  throw new Error(
    `The assessment generator could not produce a valid test after ${MAX_ATTEMPTS} attempts: ${lastProblems.join(
      " "
    )}`
  );
}
