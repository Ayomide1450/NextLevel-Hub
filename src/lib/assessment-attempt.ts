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
import { maskEmail } from "@/lib/mask-email";
import { checkCandidateIdentity, type IdentityRefusal } from "@/lib/assessment-identity";
import {
  POINTS_PER_ITEM,
  getRoleFamily,
  isTraitItemType,
  questionCountFor,
} from "@/lib/assessment-roles";
import {
  batteryDeadlineFor,
  canAcceptSectionAnswer,
  hasTimedOut,
  isSectionOpen,
  resolveCurrentSection,
  sectionAllowances,
  sectionDeadlineFor,
  sectionRemainingSeconds,
  sectionTimedOut,
} from "@/lib/assessment-timer";
import {
  autoScoreAnswer,
  scoredQuestionsOnly,
  suggestRubricScores,
  summarizeAssessmentScore,
  type ScorableAnswer,
  type ScorableQuestion,
} from "@/lib/assessment-scoring";
import {
  buildSectionPlan,
  getSection,
  parseSectionPlan,
  planTotalItems,
  planTotalSeconds,
  type AssessmentSectionValue,
  type SectionPlanEntry,
} from "@/lib/assessment-sections";
import { buildBatteryQuestions, paperMaxScore } from "@/lib/assessment-paper";
import { buildTraitProfile, detectUninformativeResponses } from "@/lib/assessment-personality";
import { PERSONALITY_STEM } from "@/lib/assessment-bank-personality";
import { toCandidateQuestions, type CandidateSafeQuestion } from "@/lib/assessment-questions";
import { recordInviteEvent } from "@/lib/interview-invite-events";

/**
 * Reads a template's per-section duration overrides out of its JSON column.
 *
 * Unrecognised keys and non-numeric values are dropped rather than coerced —
 * a malformed override must fall back to the section's default, never to
 * zero, which would hand the candidate a section with no time on the clock.
 */
function parseDurationOverrides(
  value: unknown
): Partial<Record<AssessmentSectionValue, number>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Partial<Record<AssessmentSectionValue, number>> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) continue;
    out[key as AssessmentSectionValue] = raw;
  }
  return out;
}

/** The section plan for a template, as it would be issued right now. */
export function planForTemplate(template: {
  sections: string[];
  roleFamily: string;
  durationSeconds: number;
  sectionDurationsJson?: unknown;
}): SectionPlanEntry[] {
  return buildSectionPlan({
    sections: template.sections,
    roleItemCount: questionCountFor(getRoleFamily(template.roleFamily)),
    roleDurationSeconds: template.durationSeconds,
    durationOverrides: parseDurationOverrides(template.sectionDurationsJson),
  });
}

/** The unguessable path segment in the emailed assessment link. */
export function generateAssessmentToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * How long a candidate has to START an assessment when the recruiter doesn't
 * pick a date. 48 hours, matching the interview invite's own TTL.
 *
 * It is a default rather than an option-to-have-none because an assessment
 * with no `dueAt` is worse than it looks in two compounding ways: it sits
 * open forever, so a role stays un-closeable; and it is invisible to
 * `autoCloseUnfinishedAssessments`, which refuses to close anybody out
 * against a date nobody gave them. The combination meant a recruiter who
 * left the field blank got a candidate who could neither be chased nor
 * closed — the pipeline simply leaked them.
 *
 * Applied HERE, at the point of issue, rather than in the send route,
 * because the recruiter batch and the public self-registration link are two
 * separate callers and the second one never passed a date at all. One
 * enforcement point is the only way both inherit it.
 *
 * **If this number changes, the invite email's "start it by" copy is already
 * generated from the stored `dueAt`, so it follows automatically** — but the
 * 48 hours quoted in the interview invite email is a separate literal
 * (INVITE_TTL_MS in interview-invite.ts). They are intentionally the same
 * figure; keep them that way or say why.
 */
export const DEFAULT_ASSESSMENT_DUE_MS = 48 * 60 * 60 * 1000;

export function defaultAssessmentDueAt(now: Date = new Date()): Date {
  return new Date(now.getTime() + DEFAULT_ASSESSMENT_DUE_MS);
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
  /**
   * Pre-confirms the identity check, for the self-registration link ONLY.
   *
   * Those candidates typed their name and email into the registration form
   * one moment earlier; asking for the same two facts again on the next
   * screen is a dead end dressed as security, and the second prompt would
   * be checked against the address they themselves just supplied — the
   * check has nothing to verify them against. Recorded as self-asserted
   * either way, which the report already says (`publicLinkId` is set).
   */
  identityConfirmedName?: string | null;
}): Promise<{ id: string; token: string; warnings: string[] } | null> {
  const template = await prisma.assessmentTemplate.findFirst({
    where: { id: args.templateId, deletedAt: null },
    include: { questions: { orderBy: { order: "asc" } } },
  });
  if (!template || template.questions.length === 0) return null;

  const token = generateAssessmentToken();
  const plan = planForTemplate(template);

  // The paper is assembled here, at issue time, rather than being read from
  // the template: the three fixed-bank sections are not stored on the
  // template at all, only the role questions are. Seeded on the TEMPLATE id
  // so every candidate for this role draws the identical bank items — see
  // the assessment-paper.ts header.
  const paper = buildBatteryQuestions({
    plan,
    roleQuestions: template.questions.filter((q) => q.section === "ROLE"),
    seed: template.id,
  });

  const assessment = await prisma.$transaction(async (tx) => {
    const created = await tx.candidateAssessment.create({
      data: {
        inviteId: args.inviteId,
        token,
        kind: "LIVE_TIMED",
        title: template.title,
        brief: template.instructions,
        // `null` and "not supplied" both mean the default, so there is no
        // way to issue an assessment with no start-by date at all. See
        // DEFAULT_ASSESSMENT_DUE_MS for why that option was removed rather
        // than left to the caller.
        dueAt: args.dueAt ?? defaultAssessmentDueAt(),
        status: "SENT",
        roleFamily: template.roleFamily,
        templateId: template.id,
        publicLinkId: args.publicLinkId ?? null,
        identityConfirmedName: args.identityConfirmedName ?? null,
        identityConfirmedAt: args.identityConfirmedName ? new Date() : null,
        // Kept as the ROLE section's own duration, which is what the column
        // has always meant on a template. The battery's total comes from
        // sectionsJson and must not be derived from this.
        durationSeconds: template.durationSeconds,
        extraTimeSeconds: args.extraTimeSeconds ?? 0,
        // Snapshot of the whole battery shape. Everything downstream reads
        // this and never the template, so a recruiter editing the template
        // tomorrow cannot change a test somebody is sitting today.
        sectionsJson: plan as unknown as object,
        // paperMaxScore sums `points`, which is 0 on every personality item,
        // so the maximum is the scored maximum by construction.
        maxScore: paperMaxScore(paper.questions),
        sentAt: new Date(),
      },
      select: { id: true, token: true },
    });

    await tx.assessmentQuestion.createMany({
      data: paper.questions.map((q) => ({
        // Snapshot: assessmentId set, templateId deliberately NOT — see
        // assertExactlyOneOwner in assessment-questions.ts.
        assessmentId: created.id,
        order: q.order,
        section: q.section,
        type: q.type,
        prompt: q.prompt,
        passage: q.passage,
        codeSnippet: q.codeSnippet,
        language: q.language,
        options: q.options,
        correctOptions: q.correctOptions,
        expectedAnswer: q.expectedAnswer,
        rubric: q.rubric,
        points: q.points,
        skill: q.skill,
        traitKey: q.traitKey,
        bankItemId: q.bankItemId,
      })),
    });

    return created;
  });

  if (paper.warnings.length > 0) {
    console.warn(`Assessment ${assessment.id} issued with warnings:`, paper.warnings);
  }

  return { ...assessment, warnings: paper.warnings };
}

/** What the candidate is told about one section, before and during. */
export type CandidateSectionView = {
  section: string;
  label: string;
  blurb: string;
  itemCount: number;
  durationSeconds: number;
  /** False for the personality section, and said so in those words. */
  scored: boolean;
  /** "DONE" | "CURRENT" | "UPCOMING" */
  state: "DONE" | "CURRENT" | "UPCOMING";
};

export type CandidateAssessmentView = {
  id: string;
  title: string;
  instructions: string;
  status: string;
  roleTitle: string;
  companyName: string;
  roleFamilyLabel: string;
  /** Total allowance across every section, accommodation included. */
  totalSeconds: number;
  /**
   * Seconds left in the CURRENT SECTION, not in the battery. Null before the
   * attempt starts.
   *
   * The section clock is the one that matters to a candidate: it is what
   * stops them answering, and showing them a battery-wide figure instead
   * would let them plan around time they cannot actually spend here.
   */
  remainingSeconds: number | null;
  open: boolean;
  timedOut: boolean;
  dueAt: Date | null;
  /**
   * The start-by deadline passed before they ever began.
   *
   * Computed here rather than in the client, for the same reason every other
   * deadline in this feature is: the server owns the clock. A client
   * comparing `dueAt` to its own `Date.now()` would also disagree with
   * `startAttempt` on a device with a wrong clock — showing a candidate the
   * landing card for a test the server will refuse, or worse, telling
   * somebody they are too late when they are not.
   */
  startByPassed: boolean;
  /** The whole battery, so the landing page can show what is coming. */
  sections: CandidateSectionView[];
  /** Index into `sections`, or null once every section is done. */
  currentSectionIndex: number | null;
  awaitingSectionStart: boolean;
  resumeFromIndex: number;
  previousSectionTimedOut: boolean;
  /** Shown above the personality items; null for every other section. */
  sectionStem: string | null;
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

  /**
   * Whether the candidate has confirmed the address this was sent to. False
   * means the runner shows the identity form instead of the Start button —
   * and `startAttempt` refuses regardless of what the client does.
   */
  identityConfirmed: boolean;
  /**
   * Masked invited address, e.g. `ad•••••@example.com`, shown beside the
   * identity form. This is the only hint given: enough for the real
   * recipient to notice they are about to type their other address, not
   * enough for somebody holding a forwarded link to learn it.
   */
  candidateEmailHint: string;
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
        select: { roleTitle: true, companyName: true, deletedAt: true, candidateEmail: true },
      },
    },
  });

  if (!assessment) return null;
  if (assessment.invite.deletedAt) return null;
  if (assessment.status === "WITHDRAWN") return null;

  const plan = parseSectionPlan(assessment.sectionsJson);
  const allowances = sectionAllowances(plan, assessment.extraTimeSeconds);

  const sectionClock = {
    plan,
    sectionIndex: assessment.sectionIndex,
    sectionEndsAt: assessment.sectionEndsAt,
  };
  // Where they SHOULD be, which is not always where sectionIndex says: a
  // candidate whose section clock expired while the tab was shut has
  // advanced, even though nothing has written the new index yet.
  const currentIndex = assessment.startedAt ? resolveCurrentSection(sectionClock, now) : 0;

  const savedAnswers: CandidateAssessmentView["savedAnswers"] = {};
  for (const a of assessment.answers) {
    savedAnswers[a.questionId] = {
      responseText: a.responseText,
      selectedOptions: a.selectedOptions,
    };
  }

  const currentSection = currentIndex === null ? null : plan[currentIndex] ?? null;

  // The paper is served ONE SECTION AT A TIME, and only while that section's
  // clock is running. Two separate reasons, both of which a single
  // battery-wide check would miss:
  //
  //   * Serving everything would let a candidate read the role questions
  //     during the English section — twenty extra minutes of thinking time
  //     on the part that decides the hire.
  //   * Serving anything before the clock starts makes fetching the landing
  //     page a free, untimed preview of the whole paper, which is the
  //     easiest possible way to defeat the timer.
  const batteryExpired = hasTimedOut(
    {
      startedAt: assessment.startedAt,
      attemptEndsAt: assessment.attemptEndsAt,
      durationSeconds: assessment.durationSeconds,
      extraTimeSeconds: assessment.extraTimeSeconds,
    },
    now
  );

  const sectionIsOpen =
    currentIndex !== null &&
    assessment.startedAt !== null &&
    // The whole-battery backstop closes the section too. Without this a
    // candidate past `attemptEndsAt` with a still-live section clock would
    // be served questions that `saveAnswer` then refuses — answering into
    // a form that silently discards the work, which is the worst possible
    // way to tell someone their time is up.
    !batteryExpired &&
    // A section the candidate has not entered yet has no deadline stamped,
    // so isSectionOpen is false for it. That is correct: they get its
    // questions when they enter it, not before.
    isSectionOpen({ ...sectionClock, sectionIndex: currentIndex }, now);

  const visibleQuestions = sectionIsOpen
    ? assessment.questions.filter((q) => q.section === currentSection?.section)
    : [];

  const batteryClock = {
    startedAt: assessment.startedAt,
    attemptEndsAt: assessment.attemptEndsAt,
    durationSeconds: assessment.durationSeconds,
    extraTimeSeconds: assessment.extraTimeSeconds,
  };

  return {
    id: assessment.id,
    title: assessment.title,
    instructions: assessment.brief,
    status: assessment.status,
    roleTitle: assessment.invite.roleTitle,
    companyName: assessment.invite.companyName,
    roleFamilyLabel: getRoleFamily(assessment.roleFamily).label,
    totalSeconds: allowances.reduce((sum, n) => sum + n, 0),
    remainingSeconds: assessment.startedAt
      ? sectionRemainingSeconds({ ...sectionClock, sectionIndex: currentIndex ?? 0 }, now)
      : null,
    open: sectionIsOpen,
    // The battery backstop, not the section clock: a section running out is
    // an ordinary step forward, and only an attempt that has run past the
    // whole-battery deadline is actually over.
    timedOut: hasTimedOut(batteryClock, now) || (assessment.startedAt !== null && currentIndex === null),
    dueAt: assessment.dueAt,
    // Only meaningful for an attempt that never began — `dueAt` gates
    // starting, not finishing, so somebody already part-way through is
    // governed by their own clock and must never be told the window closed.
    startByPassed:
      assessment.startedAt === null &&
      assessment.dueAt !== null &&
      assessment.dueAt.getTime() <= now.getTime(),
    // A started attempt is treated as confirmed: it could not have started
    // otherwise, and re-asking somebody mid-test would strand them.
    identityConfirmed: assessment.identityConfirmedAt !== null || assessment.startedAt !== null,
    candidateEmailHint: maskEmail(assessment.invite.candidateEmail),
    sections: plan.map((entry, index) => {
      const def = getSection(entry.section);
      return {
        section: entry.section,
        label: def.label,
        blurb: def.candidateBlurb,
        itemCount: entry.itemCount,
        durationSeconds: allowances[index] ?? entry.durationSeconds,
        scored: entry.scored,
        state:
          currentIndex === null
            ? ("DONE" as const)
            : index < currentIndex
              ? ("DONE" as const)
              : index === currentIndex
                ? ("CURRENT" as const)
                : ("UPCOMING" as const),
      };
    }),
    currentSectionIndex: currentIndex,
    // --- Resuming between sections ---------------------------------------
    //
    // The interstitial card used to live ONLY in client state, set when a
    // section ended in that tab. So a candidate whose section clock expired
    // while the tab was shut reloaded into: `open` false (the expired
    // section's deadline is still the one stamped), no client state, and
    // therefore the landing card — whose Start button calls the idempotent
    // `startAttempt` and changes nothing. They were locked out of the rest
    // of their own assessment with the battery clock still running, which
    // is the exact failure the per-section design exists to prevent.
    //
    // The server knows perfectly well where they are, so it says so, and
    // the client renders the interstitial from this rather than from
    // whether it happened to witness the transition.
    // Not when the battery itself is over — there is no next section to
    // offer then, and showing the interstitial would invite the candidate
    // to press a button that can only refuse them.
    awaitingSectionStart:
      assessment.startedAt !== null && currentIndex !== null && !sectionIsOpen && !batteryExpired,
    // What `/section` must be told to advance FROM: the stored index, not
    // the resolved one. `advanceSection` claims on `sectionIndex: fromIndex`
    // and an expiry-driven advance has not written the new index yet.
    resumeFromIndex: assessment.sectionIndex,
    // Distinguishes "you finished that section" from "that section's time
    // ran out" after a reload, so the wording stays honest either way.
    previousSectionTimedOut: currentIndex !== null && currentIndex > assessment.sectionIndex,
    sectionStem: currentSection?.section === "PERSONALITY" ? PERSONALITY_STEM : null,
    // Always populated, including before the attempt starts, which is the
    // whole reason it is separate from `questions.length`: the paper is
    // withheld until the clock runs, but somebody deciding whether to commit
    // an hour right now is entitled to know how many questions that is.
    questionCount: planTotalItems(plan),
    questions: toCandidateQuestions(visibleQuestions),
    savedAnswers,
  };
}

export type ConfirmIdentityResult =
  | { ok: true; alreadyConfirmed: boolean }
  | { ok: false; reason: "NOT_FOUND" | IdentityRefusal };

/**
 * Records that the candidate confirmed the address their invitation was sent
 * to. `startAttempt` refuses until this has happened.
 *
 * Idempotent: a refresh or a double-submit returns `alreadyConfirmed` rather
 * than an error, and never overwrites the first confirmation. The name on
 * the first one is the one that stands — a second POST with a different name
 * must not be able to relabel a test that is already underway.
 */
export async function confirmIdentity(
  token: string,
  submitted: { name: unknown; email: unknown },
  now: Date = new Date()
): Promise<ConfirmIdentityResult> {
  const assessment = await prisma.candidateAssessment.findUnique({
    where: { token },
    select: {
      id: true,
      status: true,
      identityConfirmedAt: true,
      invite: { select: { deletedAt: true, candidateEmail: true } },
    },
  });

  // Same single "not found" as everywhere else on this surface: unknown,
  // withdrawn and deleted must not be distinguishable to a caller holding a
  // guessed token.
  if (!assessment || assessment.invite.deletedAt) return { ok: false, reason: "NOT_FOUND" };
  if (assessment.status === "WITHDRAWN") return { ok: false, reason: "NOT_FOUND" };
  if (assessment.identityConfirmedAt) return { ok: true, alreadyConfirmed: true };

  const check = checkCandidateIdentity({
    submittedName: submitted.name,
    submittedEmail: submitted.email,
    invitedEmail: assessment.invite.candidateEmail,
  });
  if (!check.ok) return { ok: false, reason: check.reason };

  // Conditional on still being unconfirmed, so two simultaneous submits
  // resolve to one stored name rather than the later one winning.
  await prisma.candidateAssessment.updateMany({
    where: { id: assessment.id, identityConfirmedAt: null },
    data: { identityConfirmedAt: now, identityConfirmedName: check.name },
  });

  return { ok: true, alreadyConfirmed: false };
}

export type StartAttemptResult =
  | { ok: true; alreadyRunning: boolean; attemptEndsAt: Date }
  | {
      ok: false;
      reason:
        | "NOT_FOUND"
        | "ALREADY_SUBMITTED"
        | "PAST_DUE"
        | "TIMED_OUT"
        | "NO_QUESTIONS"
        | "IDENTITY_NOT_CONFIRMED";
    };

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
      identityConfirmedAt: true,
      sectionsJson: true,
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

  // The single enforcement point for the identity check — same arrangement
  // as `reviewedAt` gating every send. Checked here rather than in the route
  // because the route is one of several callers and this is the function
  // that hands out a deadline; a check the UI performs is a check a client
  // can skip by POSTing straight to /start.
  //
  // Deliberately BEFORE the already-running branch would matter: an attempt
  // can only be running if it was started, and it could only be started
  // after confirming, so an in-flight candidate is never asked again.
  if (!assessment.identityConfirmedAt && !assessment.startedAt) {
    return { ok: false, reason: "IDENTITY_NOT_CONFIRMED" };
  }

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

  const plan = parseSectionPlan(assessment.sectionsJson);
  if (plan.length === 0) return { ok: false, reason: "NO_QUESTIONS" };

  // Two clocks start together: the whole-battery backstop, and the first
  // section's own deadline. The section clock is what will actually stop
  // them answering — see the per-section clock block in assessment-timer.ts.
  const attemptEndsAt = batteryDeadlineFor(plan, assessment.extraTimeSeconds, now);
  const sectionEndsAt = sectionDeadlineFor(plan, 0, assessment.extraTimeSeconds, now);

  const claimed = await prisma.candidateAssessment.updateMany({
    // startedAt: null in the WHERE is the whole guard — two concurrent
    // starts both pass the read above, and only one can match here.
    where: { id: assessment.id, startedAt: null },
    data: {
      startedAt: now,
      attemptEndsAt,
      sectionIndex: 0,
      sectionEndsAt,
      status: "STARTED",
    },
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

export type AdvanceSectionResult =
  | { ok: true; done: boolean; sectionIndex: number; sectionEndsAt: Date | null }
  | { ok: false; reason: "NOT_FOUND" | "NOT_STARTED" | "ALREADY_SUBMITTED" };

/**
 * Moves the candidate to the next section and stamps its deadline.
 *
 * Called when they press "continue" at the end of a section, and also
 * lazily when a request arrives for a section whose clock already expired —
 * so an abandoned tab resumes at the right place instead of stranding the
 * attempt.
 *
 * **There is no going back.** A finished section's clock has been spent, and
 * letting a candidate return to it would mean either giving them time twice
 * or showing them a section they cannot answer. Stated plainly on the
 * section intro card so it is never a surprise.
 *
 * Idempotent in the same way startAttempt is, and for the same reason: the
 * conditional `updateMany` on the CURRENT index means a double-click, a
 * retry, or two tabs cannot skip a section between them. The second write
 * matches nothing and the caller re-reads.
 */
export async function advanceSection(
  token: string,
  /**
   * The index the client believes it is leaving. Guards against a stale tab
   * advancing twice — without it, a page left open through two sections
   * would skip one on its next click.
   */
  fromIndex: number,
  now: Date = new Date()
): Promise<AdvanceSectionResult> {
  const assessment = await prisma.candidateAssessment.findUnique({
    where: { token },
    select: {
      id: true,
      status: true,
      startedAt: true,
      attemptEndsAt: true,
      durationSeconds: true,
      sectionIndex: true,
      sectionEndsAt: true,
      sectionsJson: true,
      extraTimeSeconds: true,
      invite: { select: { deletedAt: true } },
    },
  });

  if (!assessment || assessment.invite.deletedAt) return { ok: false, reason: "NOT_FOUND" };
  if (assessment.status === "WITHDRAWN") return { ok: false, reason: "NOT_FOUND" };
  if (assessment.status === "SUBMITTED" || assessment.status === "SCORED") {
    return { ok: false, reason: "ALREADY_SUBMITTED" };
  }
  if (!assessment.startedAt) return { ok: false, reason: "NOT_STARTED" };

  // The battery backstop, checked BEFORE a fresh section deadline is
  // stamped. `attemptEndsAt` is the sum of every section plus 20 minutes of
  // slack, and its whole job is to stop an abandoned attempt sitting open
  // forever — which it cannot do if opening a new section is allowed to
  // write a deadline beyond it. Treated as the end of the battery rather
  // than an error: the candidate's saved answers are intact and the caller
  // finalizes, exactly as it does for the last section.
  if (
    hasTimedOut(
      {
        startedAt: assessment.startedAt,
        attemptEndsAt: assessment.attemptEndsAt,
        durationSeconds: assessment.durationSeconds,
        extraTimeSeconds: assessment.extraTimeSeconds,
      },
      now
    )
  ) {
    return { ok: true, done: true, sectionIndex: assessment.sectionIndex, sectionEndsAt: null };
  }

  const plan = parseSectionPlan(assessment.sectionsJson);
  const nextIndex = assessment.sectionIndex + 1;

  // Past the last section: the battery is over and the caller should
  // finalize. Reported as success-with-done rather than an error, because
  // "I have finished the last section" is the normal way to reach here.
  if (nextIndex >= plan.length) {
    return { ok: true, done: true, sectionIndex: assessment.sectionIndex, sectionEndsAt: null };
  }

  const sectionEndsAt = sectionDeadlineFor(plan, nextIndex, assessment.extraTimeSeconds, now);

  const claimed = await prisma.candidateAssessment.updateMany({
    where: { id: assessment.id, sectionIndex: fromIndex },
    data: { sectionIndex: nextIndex, sectionEndsAt },
  });

  if (claimed.count === 0) {
    // Someone else already advanced — almost always this candidate's other
    // tab. Report where they actually are rather than failing.
    const fresh = await prisma.candidateAssessment.findUnique({
      where: { id: assessment.id },
      select: { sectionIndex: true, sectionEndsAt: true },
    });
    if (!fresh) return { ok: false, reason: "NOT_FOUND" };
    return {
      ok: true,
      done: fresh.sectionIndex >= plan.length,
      sectionIndex: fresh.sectionIndex,
      sectionEndsAt: fresh.sectionEndsAt,
    };
  }

  return { ok: true, done: false, sectionIndex: nextIndex, sectionEndsAt };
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
  | {
      ok: false;
      reason:
        | "NOT_FOUND"
        | "NOT_STARTED"
        | "EXPIRED"
        | "ALREADY_SUBMITTED"
        | "BAD_QUESTION"
        /** The question is real, but belongs to a section they are no longer in. */
        | "WRONG_SECTION";
    };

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
      sectionsJson: true,
      sectionIndex: true,
      sectionEndsAt: true,
      invite: { select: { deletedAt: true } },
    },
  });

  if (!assessment || assessment.invite.deletedAt) return { ok: false, reason: "NOT_FOUND" };
  if (assessment.status === "SUBMITTED" || assessment.status === "SCORED") {
    return { ok: false, reason: "ALREADY_SUBMITTED" };
  }
  if (!assessment.startedAt) return { ok: false, reason: "NOT_STARTED" };

  const plan = parseSectionPlan(assessment.sectionsJson);
  const sectionClock = {
    plan,
    sectionIndex: assessment.sectionIndex,
    sectionEndsAt: assessment.sectionEndsAt,
  };

  // The SECTION clock gates the write. The grace window applies here and
  // only here — see ANSWER_GRACE_MS.
  if (!canAcceptSectionAnswer(sectionClock, now)) return { ok: false, reason: "EXPIRED" };

  // ...but the whole-battery backstop still has to hold, or it is not a
  // backstop. A candidate who idles between sections past `attemptEndsAt`
  // and is then handed a fresh section deadline would keep answering
  // indefinitely on a section clock that knows nothing about the battery.
  if (
    hasTimedOut(
      {
        startedAt: assessment.startedAt,
        attemptEndsAt: assessment.attemptEndsAt,
        durationSeconds: assessment.durationSeconds,
        extraTimeSeconds: assessment.extraTimeSeconds,
      },
      now
    )
  ) {
    return { ok: false, reason: "EXPIRED" };
  }

  // The question must belong to THIS assessment. Without this check a token
  // holder could write an answer row against any question id in the
  // database, including another candidate's.
  const question = await prisma.assessmentQuestion.findFirst({
    where: { id: input.questionId, assessmentId: assessment.id },
    select: { id: true, options: true, section: true },
  });
  if (!question) return { ok: false, reason: "BAD_QUESTION" };

  // ...and to the section they are CURRENTLY in. The assessment-level check
  // above is not enough: without this, a candidate who kept the English
  // section's payload could keep answering it from the role section, giving
  // themselves the English allowance twice over. It also stops them
  // answering ahead into a section whose clock has not started.
  const currentSection = plan[assessment.sectionIndex]?.section;
  if (!currentSection || question.section !== currentSection) {
    return { ok: false, reason: "WRONG_SECTION" };
  }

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

  // The section's remaining time, which is what the client's countdown
  // re-syncs against on every autosave.
  return { ok: true, remainingSeconds: sectionRemainingSeconds(sectionClock, now) };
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

  // Either clock running out counts, and the section clock is the one that
  // normally does. A candidate whose last section expired with the page open
  // ran out of time in every sense that matters to the report, and deriving
  // this from the battery backstop alone would miss that — leaving the
  // RAN_OUT_OF_TIME flag unset on exactly the attempt it exists to protect.
  const timedOut =
    sectionTimedOut(
      {
        plan: parseSectionPlan(assessment.sectionsJson),
        sectionIndex: assessment.sectionIndex,
        sectionEndsAt: assessment.sectionEndsAt,
      },
      now
    ) ||
    hasTimedOut(
      {
        startedAt: assessment.startedAt,
        attemptEndsAt: assessment.attemptEndsAt,
        durationSeconds: assessment.durationSeconds,
        extraTimeSeconds: assessment.extraTimeSeconds,
      },
      now
    );

  const answersById = new Map(assessment.answers.map((a) => [a.questionId, a]));

  // --- The personality section, kept entirely out of the score -----------
  //
  // Computed first and separately, from the trait items only. It writes to
  // its own column and contributes nothing to autoScore or maxScore. See
  // assessment-personality.ts.
  const traitQuestions = assessment.questions.filter(
    (q) => isTraitItemType(q.type) && q.traitKey
  );
  const traitProfile =
    traitQuestions.length === 0
      ? null
      : {
          ...buildTraitProfile(
            traitQuestions.map((q) => ({ questionId: q.id, traitKey: q.traitKey! })),
            traitQuestions.map((q) => ({
              questionId: q.id,
              selectedOptions: answersById.get(q.id)?.selectedOptions ?? [],
            }))
          ),
          responseQuality: detectUninformativeResponses(
            traitQuestions.map((q) => ({
              questionId: q.id,
              selectedOptions: answersById.get(q.id)?.selectedOptions ?? [],
            }))
          ),
        };

  // --- The scored sections ----------------------------------------------
  const questions: ScorableQuestion[] = scoredQuestionsOnly(
    assessment.questions.map(toScorableQuestion)
  );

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

  // Set-based rather than one upsert per question, and NOT a micro-
  // optimisation: a battery is ~64 questions, so the previous per-question
  // loop made 64 sequential round-trips to a pooled remote database inside
  // one interactive transaction and blew Prisma's 5s transaction timeout
  // (P2028) — every candidate who finished a full battery got a 500 and
  // could not submit at all. It survived the 7-question tests that preceded
  // the battery purely because 7 round-trips fit in the budget. Found by
  // submitting a real battery in a browser.
  const existingAnswerIds = new Set(assessment.answers.map((a) => a.questionId));

  // An answer row may not exist at all for a question the candidate never
  // touched. One is created so the report renders "not answered" with a
  // mark of zero, rather than a gap the reviewer has to interpret.
  //
  // Trait items get a row too, but with marks left NULL on both columns —
  // a trait item has nothing to be right about, and writing a zero here is
  // exactly how the personality section would start behaving like a scored
  // one.
  const rowsToCreate = [
    ...marks
      .filter((m) => !existingAnswerIds.has(m.question.id))
      .map((m) => ({
        assessmentId: assessment.id,
        questionId: m.question.id,
        selectedOptions: [],
        autoCorrect: m.scored.autoCorrect,
        pointsAwarded: m.scored.pointsAwarded,
      })),
    ...traitQuestions
      .filter((q) => !existingAnswerIds.has(q.id))
      .map((q) => ({
        assessmentId: assessment.id,
        questionId: q.id,
        selectedOptions: [],
        autoCorrect: null,
        pointsAwarded: null,
      })),
  ];

  // Existing rows are updated in groups keyed by the mark itself, so the
  // number of statements is bounded by the number of DISTINCT marks (in
  // practice a handful: full, zero, and any partial credit) rather than by
  // the number of questions.
  const markGroups = new Map<
    string,
    { autoCorrect: boolean | null; pointsAwarded: number | null; questionIds: string[] }
  >();
  for (const mark of marks) {
    if (!existingAnswerIds.has(mark.question.id)) continue;
    const key = `${mark.scored.autoCorrect}|${mark.scored.pointsAwarded}`;
    const group = markGroups.get(key);
    if (group) group.questionIds.push(mark.question.id);
    else
      markGroups.set(key, {
        autoCorrect: mark.scored.autoCorrect,
        pointsAwarded: mark.scored.pointsAwarded,
        questionIds: [mark.question.id],
      });
  }

  await prisma.$transaction(async (tx) => {
    if (rowsToCreate.length > 0) {
      await tx.assessmentAnswer.createMany({ data: rowsToCreate, skipDuplicates: true });
    }

    for (const group of markGroups.values()) {
      await tx.assessmentAnswer.updateMany({
        where: { questionId: { in: group.questionIds } },
        data: { autoCorrect: group.autoCorrect, pointsAwarded: group.pointsAwarded },
      });
    }

    await tx.candidateAssessment.update({
      where: { id: assessment.id },
      data: {
        status: "SUBMITTED",
        submittedAt: now,
        autoScore,
        maxScore,
        traitProfileJson: (traitProfile as unknown as object) ?? undefined,
        ...integrityRollup,
      },
    });
  },
  {
    // Headroom over Prisma's 5s default. The set-based writes above are
    // what actually fixed the timeout, but this is the last write of a
    // test a candidate has already sat: if it fails they cannot submit,
    // and there is no retake. A slow pooled connection should not be the
    // thing that loses someone's completed assessment.
    timeout: 20_000,
    maxWait: 10_000,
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
    // The `points > 0` fallback is only safe because trait items are
    // filtered out before this runs — they are stored with points: 0, so
    // passing one through here would quietly make it worth ten marks. See
    // scoredQuestionsOnly in assessment-scoring.ts.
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

    const questions = scoredQuestionsOnly(assessment.questions.map(toScorableQuestion));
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

  // Recomputed at read time rather than read from traitProfileJson, so a fix
  // to the trait maths shows up on existing reports. Safe to recompute here
  // precisely because it is NOT a score: nobody has acted on a band the way
  // they may have acted on a mark, which is why the marks are stored and
  // deliberately not re-derived (see finalizeAttempt).
  const traitQuestions = assessment.questions.filter((q) => isTraitItemType(q.type) && q.traitKey);
  const traitResponses = traitQuestions.map((q) => ({
    questionId: q.id,
    selectedOptions: assessment.answers.find((a) => a.questionId === q.id)?.selectedOptions ?? [],
  }));

  return {
    assessment,
    summary: summarizeAssessmentScore(assessment.questions.map(toScorableQuestion), answers),
    personality:
      traitQuestions.length === 0
        ? null
        : {
            ...buildTraitProfile(
              traitQuestions.map((q) => ({ questionId: q.id, traitKey: q.traitKey! })),
              traitResponses
            ),
            responseQuality: detectUninformativeResponses(traitResponses),
          },
    /** The battery as it was issued, for the per-section breakdown. */
    plan: parseSectionPlan(assessment.sectionsJson),
  };
}
