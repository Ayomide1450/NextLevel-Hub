// The attempt lifecycle: issue, start, autosave, finalize.
//
// Everything in here touches the database. The clock arithmetic it relies on
// lives in assessment-timer.ts and the marking in assessment-scoring.ts,
// both framework-free and unit-tested — this module is the orchestration, and
// is deliberately thin enough that the parts worth testing aren't trapped
// inside it.
//
// Routes should call these functions rather than writing assessment rows
// directly, for the same reason every interview route calls
// authorizeInterviewSession instead of doing its own ownership check: there
// are several entry points (recruiter-issued, self-registered, resumed,
// timed-out) and the rules only hold if there is one implementation of them.

import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/error-log";
import {
  POINTS_PER_ITEM,
  getRoleFamily,
  totalAllowedSeconds,
} from "@/lib/assessment-roles";
import {
  canAcceptAnswer,
  deadlineFor,
  hasTimedOut,
  isAttemptOpen,
  remainingSeconds,
} from "@/lib/assessment-timer";
import {
  autoScoreAnswer,
  suggestRubricScores,
  summarizeAssessmentScore,
  type ScorableAnswer,
  type ScorableQuestion,
} from "@/lib/assessment-scoring";
import { toCandidateQuestions, type CandidateSafeQuestion } from "@/lib/assessment-questions";
import { recordInviteEvent } from "@/lib/interview-invite-events";

/** The unguessable path segment in the emailed assessment link. */
export function generateAssessmentToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * Issues an assessment to one candidate by snapshotting a template.
 *
 * The copy is the point — see the AssessmentTemplate header in
 * schema.prisma. Done inside a transaction so an assessment can never exist
 * with a partial question set: a candidate opening a 7-question test that
 * only saved 4 rows would sit a different exam from everyone else and
 * nothing downstream would notice.
 */
export async function issueAssessmentFromTemplate(args: {
  inviteId: string;
  templateId: string;
  dueAt?: Date | null;
  extraTimeSeconds?: number;
  publicLinkId?: string | null;
}): Promise<{ id: string; token: string } | null> {
  const template = await prisma.assessmentTemplate.findFirst({
    where: { id: args.templateId, deletedAt: null },
    include: { questions: { orderBy: { order: "asc" } } },
  });
  if (!template || template.questions.length === 0) return null;

  const token = generateAssessmentToken();

  const assessment = await prisma.$transaction(async (tx) => {
    const created = await tx.candidateAssessment.create({
      data: {
        inviteId: args.inviteId,
        token,
        kind: "LIVE_TIMED",
        title: template.title,
        brief: template.instructions,
        dueAt: args.dueAt ?? null,
        status: "SENT",
        roleFamily: template.roleFamily,
        templateId: template.id,
        publicLinkId: args.publicLinkId ?? null,
        durationSeconds: template.durationSeconds,
        extraTimeSeconds: args.extraTimeSeconds ?? 0,
        maxScore: template.questions.reduce(
          (sum, q) => sum + (q.points > 0 ? q.points : POINTS_PER_ITEM),
          0
        ),
        sentAt: new Date(),
      },
      select: { id: true, token: true },
    });

    await tx.assessmentQuestion.createMany({
      data: template.questions.map((q) => ({
        // Snapshot: assessmentId set, templateId deliberately NOT — see
        // assertExactlyOneOwner in assessment-questions.ts.
        assessmentId: created.id,
        order: q.order,
        type: q.type,
        prompt: q.prompt,
        codeSnippet: q.codeSnippet,
        language: q.language,
        options: q.options,
        correctOptions: q.correctOptions,
        expectedAnswer: q.expectedAnswer,
        rubric: q.rubric,
        points: q.points,
        skill: q.skill,
      })),
    });

    return created;
  });

  return assessment;
}

export type CandidateAssessmentView = {
  id: string;
  title: string;
  instructions: string;
  status: string;
  roleTitle: string;
  companyName: string;
  roleFamilyLabel: string;
  /** Total allowance in seconds, accommodation included. */
  totalSeconds: number;
  /** Null until the attempt starts. */
  remainingSeconds: number | null;
  open: boolean;
  timedOut: boolean;
  dueAt: Date | null;
  /**
   * How many questions the test has — ALWAYS populated, including before the
   * attempt starts, which is the whole reason it is separate from
   * `questions.length`.
   *
   * The questions themselves are withheld until the clock is running (a
   * pre-start fetch would otherwise be a free untimed preview of the paper),
   * but a candidate deciding whether to commit 30 minutes right now is
   * entitled to know whether that is 7 questions or 40. Reading the count
   * off the withheld array showed them a dash, which is strictly worse than
   * telling them.
   */
  questionCount: number;
  questions: CandidateSafeQuestion[];
  /** questionId → what they've saved so far, for a resumed attempt. */
  savedAnswers: Record<string, { responseText: string | null; selectedOptions: number[] }>;
};

/**
 * Loads everything a candidate's assessment page needs, from the token in
 * their link.
 *
 * Returns null for an unknown token, a withdrawn assessment, or a deleted
 * invite — all three are "this link isn't valid", and distinguishing them in
 * the response would tell an unauthenticated caller which tokens exist.
 *
 * Questions go through toCandidateQuestions, which is an allowlist. Nothing
 * in this function may hand back a raw question row.
 */
export async function loadAssessmentForCandidate(
  token: string,
  now: Date = new Date()
): Promise<CandidateAssessmentView | null> {
  const assessment = await prisma.candidateAssessment.findUnique({
    where: { token },
    include: {
      questions: { orderBy: { order: "asc" } },
      answers: true,
      invite: {
        select: { roleTitle: true, companyName: true, deletedAt: true },
      },
    },
  });

  if (!assessment) return null;
  if (assessment.invite.deletedAt) return null;
  if (assessment.status === "WITHDRAWN") return null;

  const clock = {
    startedAt: assessment.startedAt,
    attemptEndsAt: assessment.attemptEndsAt,
    durationSeconds: assessment.durationSeconds,
    extraTimeSeconds: assessment.extraTimeSeconds,
  };

  const savedAnswers: CandidateAssessmentView["savedAnswers"] = {};
  for (const a of assessment.answers) {
    savedAnswers[a.questionId] = {
      responseText: a.responseText,
      selectedOptions: a.selectedOptions,
    };
  }

  return {
    id: assessment.id,
    title: assessment.title,
    instructions: assessment.brief,
    status: assessment.status,
    roleTitle: assessment.invite.roleTitle,
    companyName: assessment.invite.companyName,
    roleFamilyLabel: getRoleFamily(assessment.roleFamily).label,
    totalSeconds: totalAllowedSeconds(clock),
    remainingSeconds: assessment.startedAt ? remainingSeconds(clock, now) : null,
    open: isAttemptOpen(clock, now),
    timedOut: hasTimedOut(clock, now),
    dueAt: assessment.dueAt,
    // The COUNT is always safe to share and is what the landing page shows.
    // The questions themselves are not — see the field comment above.
    questionCount: assessment.questions.length,
    // Only sent once the attempt is actually running. A candidate must not
    // be able to read the paper before the clock starts — fetching the
    // landing page would otherwise be a free, untimed preview of every
    // question, which is the easiest possible way to defeat the timer.
    questions: isAttemptOpen(clock, now) ? toCandidateQuestions(assessment.questions) : [],
    savedAnswers,
  };
}

export type StartAttemptResult =
  | { ok: true; alreadyRunning: boolean; attemptEndsAt: Date }
  | { ok: false; reason: "NOT_FOUND" | "ALREADY_SUBMITTED" | "PAST_DUE" | "TIMED_OUT" | "NO_QUESTIONS" };

/**
 * Starts the clock, or returns the running attempt unchanged.
 *
 * Idempotent on purpose, and this is the important property: a candidate who
 * refreshes, loses connection, or double-clicks the start button must get
 * their existing deadline back, not a fresh one (which would hand out
 * unlimited time) and not an error (which would strand them outside a test
 * they already began). The conditional `updateMany` is what makes two
 * simultaneous starts resolve to one — the same pattern the scheduling plan
 * records for slot booking.
 */
export async function startAttempt(token: string, now: Date = new Date()): Promise<StartAttemptResult> {
  const assessment = await prisma.candidateAssessment.findUnique({
    where: { token },
    select: {
      id: true,
      inviteId: true,
      status: true,
      startedAt: true,
      attemptEndsAt: true,
      durationSeconds: true,
      extraTimeSeconds: true,
      dueAt: true,
      invite: { select: { deletedAt: true, candidateName: true } },
      _count: { select: { questions: true } },
    },
  });

  if (!assessment || assessment.invite.deletedAt) return { ok: false, reason: "NOT_FOUND" };
  if (assessment.status === "WITHDRAWN") return { ok: false, reason: "NOT_FOUND" };
  if (assessment.status === "SUBMITTED" || assessment.status === "SCORED") {
    return { ok: false, reason: "ALREADY_SUBMITTED" };
  }
  if (assessment._count.questions === 0) return { ok: false, reason: "NO_QUESTIONS" };

  const clock = {
    startedAt: assessment.startedAt,
    attemptEndsAt: assessment.attemptEndsAt,
    durationSeconds: assessment.durationSeconds,
    extraTimeSeconds: assessment.extraTimeSeconds,
  };

  // Already running — hand back the same deadline.
  if (assessment.startedAt && assessment.attemptEndsAt) {
    if (hasTimedOut(clock, now)) return { ok: false, reason: "TIMED_OUT" };
    return { ok: true, alreadyRunning: true, attemptEndsAt: assessment.attemptEndsAt };
  }

  // `dueAt` gates STARTING, not finishing. Someone who begins with two
  // minutes left before the due date still gets their full allowance — the
  // deadline they were told was when to start by, and cutting their time
  // short for starting late would be a rule nobody stated.
  if (assessment.dueAt && assessment.dueAt.getTime() <= now.getTime()) {
    return { ok: false, reason: "PAST_DUE" };
  }

  const attemptEndsAt = deadlineFor(clock, now);

  const claimed = await prisma.candidateAssessment.updateMany({
    // startedAt: null in the WHERE is the whole guard — two concurrent
    // starts both pass the read above, and only one can match here.
    where: { id: assessment.id, startedAt: null },
    data: { startedAt: now, attemptEndsAt, status: "STARTED" },
  });

  if (claimed.count === 0) {
    // Someone else won the race. Re-read rather than failing: the candidate
    // is mid-start and the other write is theirs too.
    const fresh = await prisma.candidateAssessment.findUnique({
      where: { id: assessment.id },
      select: { attemptEndsAt: true },
    });
    if (!fresh?.attemptEndsAt) return { ok: false, reason: "NOT_FOUND" };
    return { ok: true, alreadyRunning: true, attemptEndsAt: fresh.attemptEndsAt };
  }

  await recordInviteEvent({
    inviteId: assessment.inviteId,
    type: "ASSESSMENT_STARTED",
    actorType: "CANDIDATE",
    message: `${assessment.invite.candidateName} started their assessment.`,
  }).catch(() => {});

  return { ok: true, alreadyRunning: false, attemptEndsAt };
}

export type SaveAnswerInput = {
  questionId: string;
  responseText?: string | null;
  selectedOptions?: number[];
  timeSpentMs?: number;
  tabSwitchCount?: number;
  pasteCount?: number;
  noFaceMs?: number;
  multiFaceMs?: number;
  faceMonitoringSupported?: boolean;
};

export type SaveAnswerResult =
  | { ok: true; remainingSeconds: number }
  | { ok: false; reason: "NOT_FOUND" | "NOT_STARTED" | "EXPIRED" | "ALREADY_SUBMITTED" | "BAD_QUESTION" };

// A single answer's text ceiling. Generous enough for a long code answer,
// bounded because this endpoint is reachable with nothing but a token and an
// unbounded text column is a free write amplifier.
const MAX_RESPONSE_CHARS = 20_000;

/**
 * Autosave for one answer. Called as the candidate works, not only at
 * submit — a dropped connection or a closed laptop must not destroy a timed
 * attempt that cannot be retaken.
 *
 * Accepts writes inside ANSWER_GRACE_MS past the deadline. See that
 * constant for why saving and answering have different cutoffs.
 */
export async function saveAnswer(
  token: string,
  input: SaveAnswerInput,
  now: Date = new Date()
): Promise<SaveAnswerResult> {
  const assessment = await prisma.candidateAssessment.findUnique({
    where: { token },
    select: {
      id: true,
      status: true,
      startedAt: true,
      attemptEndsAt: true,
      durationSeconds: true,
      extraTimeSeconds: true,
      invite: { select: { deletedAt: true } },
    },
  });

  if (!assessment || assessment.invite.deletedAt) return { ok: false, reason: "NOT_FOUND" };
  if (assessment.status === "SUBMITTED" || assessment.status === "SCORED") {
    return { ok: false, reason: "ALREADY_SUBMITTED" };
  }

  const clock = {
    startedAt: assessment.startedAt,
    attemptEndsAt: assessment.attemptEndsAt,
    durationSeconds: assessment.durationSeconds,
    extraTimeSeconds: assessment.extraTimeSeconds,
  };

  if (!assessment.startedAt) return { ok: false, reason: "NOT_STARTED" };
  if (!canAcceptAnswer(clock, now)) return { ok: false, reason: "EXPIRED" };

  // The question must belong to THIS assessment. Without this check a token
  // holder could write an answer row against any question id in the
  // database, including another candidate's.
  const question = await prisma.assessmentQuestion.findFirst({
    where: { id: input.questionId, assessmentId: assessment.id },
    select: { id: true, options: true },
  });
  if (!question) return { ok: false, reason: "BAD_QUESTION" };

  const selected = [...new Set(input.selectedOptions ?? [])].filter(
    (i) => Number.isInteger(i) && i >= 0 && i < question.options.length
  );
  const responseText = (input.responseText ?? "").slice(0, MAX_RESPONSE_CHARS) || null;

  // Counters are MAX'd rather than overwritten, because autosave fires
  // repeatedly for the same question and the client reports cumulative
  // totals. Taking the larger value means a stale or re-ordered request
  // can't erase an observation that already happened — and a client cannot
  // quietly reset its own counters to zero by sending one more save.
  const existing = await prisma.assessmentAnswer.findUnique({
    where: { questionId: question.id },
    select: {
      timeSpentMs: true,
      tabSwitchCount: true,
      pasteCount: true,
      noFaceMs: true,
      multiFaceMs: true,
      faceMonitoringSupported: true,
    },
  });

  const counters = {
    timeSpentMs: Math.max(existing?.timeSpentMs ?? 0, nonNegative(input.timeSpentMs)),
    tabSwitchCount: Math.max(existing?.tabSwitchCount ?? 0, nonNegative(input.tabSwitchCount)),
    pasteCount: Math.max(existing?.pasteCount ?? 0, nonNegative(input.pasteCount)),
    noFaceMs: Math.max(existing?.noFaceMs ?? 0, nonNegative(input.noFaceMs)),
    multiFaceMs: Math.max(existing?.multiFaceMs ?? 0, nonNegative(input.multiFaceMs)),
    // Once true, stays true: support is a property of the browser, and a
    // later save reporting false would turn a monitored attempt into an
    // unmonitored-looking one.
    faceMonitoringSupported:
      (existing?.faceMonitoringSupported ?? false) || Boolean(input.faceMonitoringSupported),
  };

  await prisma.assessmentAnswer.upsert({
    where: { questionId: question.id },
    create: {
      assessmentId: assessment.id,
      questionId: question.id,
      responseText,
      selectedOptions: selected,
      answeredAt: now,
      ...counters,
    },
    update: {
      responseText,
      selectedOptions: selected,
      answeredAt: now,
      ...counters,
    },
  });

  return { ok: true, remainingSeconds: remainingSeconds(clock, now) };
}

function nonNegative(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.round(value);
}

export type FinalizeResult =
  | { ok: true; autoScore: number; maxScore: number; timedOut: boolean }
  | { ok: false; reason: "NOT_FOUND" | "NOT_STARTED" | "ALREADY_SUBMITTED" };

/**
 * Closes an attempt: marks every objective answer, rolls the integrity
 * counters up onto the assessment, and moves it to SUBMITTED.
 *
 * Called both when the candidate presses submit and when the deadline
 * passes with the page still open. `timedOut` is derived from the clock here
 * rather than taken from the caller — a client claiming it finished in time
 * must not be able to erase the RAN_OUT_OF_TIME flag, which is the one flag
 * that exists to help the candidate.
 *
 * Auto-scoring runs here rather than at read time so the stored marks are a
 * fixed record: re-deriving them on every report view would silently
 * re-mark old assessments whenever this logic changes, which is exactly what
 * must not happen to a hiring decision someone already acted on.
 */
export async function finalizeAttempt(
  token: string,
  now: Date = new Date()
): Promise<FinalizeResult> {
  const assessment = await prisma.candidateAssessment.findUnique({
    where: { token },
    include: {
      questions: { orderBy: { order: "asc" } },
      answers: true,
      invite: { select: { id: true, deletedAt: true, candidateName: true } },
    },
  });

  if (!assessment || assessment.invite.deletedAt) return { ok: false, reason: "NOT_FOUND" };
  if (assessment.status === "SUBMITTED" || assessment.status === "SCORED") {
    return { ok: false, reason: "ALREADY_SUBMITTED" };
  }
  if (!assessment.startedAt) return { ok: false, reason: "NOT_STARTED" };

  const timedOut = hasTimedOut(
    {
      startedAt: assessment.startedAt,
      attemptEndsAt: assessment.attemptEndsAt,
      durationSeconds: assessment.durationSeconds,
      extraTimeSeconds: assessment.extraTimeSeconds,
    },
    now
  );

  const questions: ScorableQuestion[] = assessment.questions.map(toScorableQuestion);
  const answersById = new Map(assessment.answers.map((a) => [a.questionId, a]));

  // Mark the objective items. Written answers are left null — the AI
  // suggestion pass runs after this and a human settles them.
  const marks = questions.map((question) => {
    const answer = answersById.get(question.id) ?? null;
    const scored = autoScoreAnswer(question, answer as ScorableAnswer | null);
    return { question, answer, scored };
  });

  const autoScore = marks.reduce((sum, m) => sum + (m.scored.pointsAwarded ?? 0), 0);
  const maxScore = questions.reduce((sum, q) => sum + q.points, 0);

  const integrityRollup = assessment.answers.reduce(
    (acc, a) => ({
      tabSwitchCount: acc.tabSwitchCount + a.tabSwitchCount,
      pasteCount: acc.pasteCount + a.pasteCount,
      noFaceMs: acc.noFaceMs + a.noFaceMs,
      multiFaceMs: acc.multiFaceMs + a.multiFaceMs,
      faceMonitoringSupported: acc.faceMonitoringSupported || a.faceMonitoringSupported,
    }),
    { tabSwitchCount: 0, pasteCount: 0, noFaceMs: 0, multiFaceMs: 0, faceMonitoringSupported: false }
  );

  await prisma.$transaction(async (tx) => {
    for (const mark of marks) {
      // An answer row may not exist at all for a question the candidate
      // never touched. One is created here so the report can render "not
      // answered" with a mark of zero, rather than a gap the reviewer has
      // to interpret.
      await tx.assessmentAnswer.upsert({
        where: { questionId: mark.question.id },
        create: {
          assessmentId: assessment.id,
          questionId: mark.question.id,
          selectedOptions: [],
          autoCorrect: mark.scored.autoCorrect,
          pointsAwarded: mark.scored.pointsAwarded,
        },
        update: {
          autoCorrect: mark.scored.autoCorrect,
          pointsAwarded: mark.scored.pointsAwarded,
        },
      });
    }

    await tx.candidateAssessment.update({
      where: { id: assessment.id },
      data: {
        status: "SUBMITTED",
        submittedAt: now,
        autoScore,
        maxScore,
        ...integrityRollup,
      },
    });
  });

  await recordInviteEvent({
    inviteId: assessment.invite.id,
    type: "ASSESSMENT_SUBMITTED",
    actorType: "CANDIDATE",
    message: timedOut
      ? `${assessment.invite.candidateName}'s assessment ended when the time limit was reached.`
      : `${assessment.invite.candidateName} submitted their assessment.`,
  }).catch(() => {});

  return { ok: true, autoScore, maxScore, timedOut };
}

function toScorableQuestion(q: {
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
}): ScorableQuestion {
  return {
    id: q.id,
    order: q.order,
    type: q.type,
    prompt: q.prompt,
    options: q.options,
    correctOptions: q.correctOptions,
    expectedAnswer: q.expectedAnswer,
    rubric: q.rubric,
    points: q.points > 0 ? q.points : POINTS_PER_ITEM,
    skill: q.skill,
  };
}

/**
 * Asks the model to mark the written answers, and stores its suggestions.
 *
 * Fire-and-forget by design — the caller submits the attempt first and
 * triggers this without awaiting it. A provider outage must not turn a
 * finished assessment into a failed submission: the candidate's answers are
 * already saved, the objective marks are already in, and a recruiter marking
 * three written answers themselves is the ordinary fallback rather than a
 * degraded state. Same contract as notifyInstantSubscribers on publish.
 */
export async function applyRubricSuggestions(assessmentId: string): Promise<void> {
  try {
    const assessment = await prisma.candidateAssessment.findUnique({
      where: { id: assessmentId },
      include: { questions: { orderBy: { order: "asc" } }, answers: true },
    });
    if (!assessment) return;

    const questions = assessment.questions.map(toScorableQuestion);
    const answers: ScorableAnswer[] = assessment.answers.map((a) => ({
      questionId: a.questionId,
      responseText: a.responseText,
      selectedOptions: a.selectedOptions,
    }));

    const suggestions = await suggestRubricScores(questions, answers);
    if (suggestions.length === 0) return;

    await prisma.$transaction(
      suggestions.map((s) =>
        prisma.assessmentAnswer.updateMany({
          // Scoped to this assessment as well as the question: a defensive
          // pair, since the suggestion ids come back from a model.
          where: { questionId: s.questionId, assessmentId },
          data: { aiScore: s.score, aiNotes: s.notes },
        })
      )
    );
  } catch (err) {
    console.error(`Rubric suggestions failed for assessment ${assessmentId}:`, err);
    logError("assessment-rubric-suggestions", err);
  }
}

/**
 * The reviewer's view of one assessment, scores and all. Server-only —
 * carries answer keys and rubrics, and must never be handed to a candidate.
 */
export async function loadAssessmentForReview(assessmentId: string) {
  const assessment = await prisma.candidateAssessment.findUnique({
    where: { id: assessmentId },
    include: {
      questions: { orderBy: { order: "asc" } },
      answers: true,
      publicLink: { select: { id: true, token: true } },
      invite: {
        select: {
          id: true,
          recruiterId: true,
          candidateName: true,
          candidateEmail: true,
          roleTitle: true,
          companyName: true,
          deletedAt: true,
        },
      },
    },
  });
  if (!assessment) return null;

  const questions = assessment.questions.map(toScorableQuestion);
  const answers: ScorableAnswer[] = assessment.answers.map((a) => ({
    questionId: a.questionId,
    responseText: a.responseText,
    selectedOptions: a.selectedOptions,
    autoCorrect: a.autoCorrect,
    pointsAwarded: a.pointsAwarded,
    aiScore: a.aiScore,
    aiNotes: a.aiNotes,
    overrideScore: a.overrideScore,
  }));

  return {
    assessment,
    summary: summarizeAssessmentScore(questions, answers),
  };
}
