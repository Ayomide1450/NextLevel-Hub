import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getTeamContext } from "@/lib/recruiter-team";
import { logError } from "@/lib/error-log";
import { recordInviteEvent, resolveActorName } from "@/lib/interview-invite-events";
import { summarizeAssessmentIntegrity } from "@/lib/assessment-integrity";
import {
  resolveAnswerPoints,
  summarizeAssessmentScore,
  type ScorableAnswer,
  type ScorableQuestion,
} from "@/lib/assessment-scoring";
import { getRoleFamily, isTraitItemType, itemTypeLabel } from "@/lib/assessment-roles";
import {
  hasTimedOut,
  sectionAllowances,
  sectionTimedOut,
  totalAllowedSecondsForDisplay,
} from "@/lib/assessment-timer";
import { getSection, parseSectionPlan, planTotalItems } from "@/lib/assessment-sections";
import { buildTraitProfile, detectUninformativeResponses } from "@/lib/assessment-personality";

/**
 * The reviewer's full view of one candidate's assessment.
 *
 * Carries answer keys, rubrics and model answers — a reviewer settling a
 * written answer needs all three. Recruiter-only; there is no
 * candidate-reachable path here, and nothing in this file goes through
 * toCandidateQuestion for that reason.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(userId);

  const assessment = await prisma.candidateAssessment.findFirst({
    where: {
      id,
      invite: { recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
    },
    include: {
      questions: { orderBy: { order: "asc" } },
      answers: true,
      template: { select: { id: true, roleTitle: true, jobDescription: true } },
      publicLink: { select: { id: true } },
      invite: {
        select: {
          id: true,
          candidateName: true,
          candidateEmail: true,
          roleTitle: true,
          companyName: true,
          stage: true,
        },
      },
    },
  });
  if (!assessment) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const plan = parseSectionPlan(assessment.sectionsJson);
  const allowances = sectionAllowances(plan, assessment.extraTimeSeconds);

  const questions: ScorableQuestion[] = assessment.questions.map((q) => ({
    id: q.id,
    order: q.order,
    type: q.type,
    prompt: q.prompt,
    options: q.options,
    correctOptions: q.correctOptions,
    expectedAnswer: q.expectedAnswer,
    rubric: q.rubric,
    points: q.points,
    skill: q.skill,
  }));

  const answersById = new Map(assessment.answers.map((a) => [a.questionId, a]));
  const scorable: ScorableAnswer[] = assessment.answers.map((a) => ({
    questionId: a.questionId,
    responseText: a.responseText,
    selectedOptions: a.selectedOptions,
    autoCorrect: a.autoCorrect,
    pointsAwarded: a.pointsAwarded,
    aiScore: a.aiScore,
    aiNotes: a.aiNotes,
    overrideScore: a.overrideScore,
  }));

  // Either clock, same as finalizeAttempt derives it — a candidate whose
  // final section expired ran out of time in the sense the report cares
  // about, even though the battery backstop never fired.
  const timedOut =
    sectionTimedOut({
      plan,
      sectionIndex: assessment.sectionIndex,
      sectionEndsAt: assessment.sectionEndsAt,
    }) ||
    hasTimedOut({
      startedAt: assessment.startedAt,
      attemptEndsAt: assessment.attemptEndsAt,
      durationSeconds: assessment.durationSeconds,
      extraTimeSeconds: assessment.extraTimeSeconds,
    });

  // Personality items are EXCLUDED from the integrity signals, and this is
  // not a nicety. The fast-answer signal fires at five seconds, and three
  // seconds is a perfectly normal, honest time to tick "I check my work
  // carefully" on a five-point scale — so including the thirty work-style
  // items would flag essentially every candidate for answering suspiciously
  // fast. It would also compare their Likert picks against a correctness
  // column that is null by design, which the "fast AND correct" signal reads
  // as a non-answer rather than as inapplicable.
  const integrity = summarizeAssessmentIntegrity(
    assessment.questions.filter((q) => !isTraitItemType(q.type)).map((q) => {
      const a = answersById.get(q.id);
      return {
        questionNumber: q.order,
        tabSwitchCount: a?.tabSwitchCount ?? 0,
        pasteCount: a?.pasteCount ?? 0,
        noFaceMs: a?.noFaceMs ?? 0,
        multiFaceMs: a?.multiFaceMs ?? 0,
        faceMonitoringSupported: a?.faceMonitoringSupported ?? false,
        timeSpentMs: a?.timeSpentMs ?? 0,
        answeredCorrectly: a?.autoCorrect ?? null,
        answered: Boolean(a && ((a.selectedOptions ?? []).length > 0 || (a.responseText ?? "").trim())),
      };
    }),
    { timedOut }
  );

  const family = getRoleFamily(assessment.roleFamily);

  const traitQuestions = assessment.questions.filter((q) => isTraitItemType(q.type) && q.traitKey);
  const traitResponses = traitQuestions.map((q) => ({
    questionId: q.id,
    selectedOptions: answersById.get(q.id)?.selectedOptions ?? [],
  }));
  const traitProfile =
    traitQuestions.length === 0
      ? null
      : {
          ...buildTraitProfile(
            traitQuestions.map((q) => ({ questionId: q.id, traitKey: q.traitKey! })),
            traitResponses
          ),
          responseQuality: detectUninformativeResponses(traitResponses),
        };

  return NextResponse.json({
    assessment: {
      id: assessment.id,
      title: assessment.title,
      instructions: assessment.brief,
      status: assessment.status,
      roleFamily: assessment.roleFamily,
      roleFamilyLabel: family.label,
      durationSeconds: assessment.durationSeconds,
      extraTimeSeconds: assessment.extraTimeSeconds,
      // The battery total, summed from the snapshotted section plan — NOT
      // totalAllowedSeconds(assessment), which reads durationSeconds and so
      // would report only the role section's allowance as the whole test.
      // Pre-battery rows have no plan, and fall back to durationSeconds
      // rather than reporting a finished 30-minute test as "0 min".
      totalSeconds: totalAllowedSecondsForDisplay(
        plan,
        assessment.durationSeconds,
        assessment.extraTimeSeconds
      ),
      startedAt: assessment.startedAt,
      attemptEndsAt: assessment.attemptEndsAt,
      submittedAt: assessment.submittedAt,
      dueAt: assessment.dueAt,
      autoScore: assessment.autoScore,
      maxScore: assessment.maxScore,
      score: assessment.score,
      reviewerNotes: assessment.reviewerNotes,
      scoredAt: assessment.scoredAt,
      timedOut,
      // Stated explicitly rather than inferred from a missing field: an
      // identity typed into a public form is not the same as one proven by
      // an emailed code, and the reviewer must see which this was.
      selfRegistered: assessment.publicLinkId !== null,
      // What the candidate typed about themselves when claiming the
      // invitation. Never compared to the invited name by the server — the
      // report shows it only when it differs, as context rather than a
      // discrepancy. See src/lib/assessment-identity.ts.
      identityConfirmedName: assessment.identityConfirmedName,
      // The job-relatedness record — why these questions, for this role.
      roleTitleAssessed: assessment.template?.roleTitle ?? assessment.invite.roleTitle,
    },
    candidate: assessment.invite,
    summary: summarizeAssessmentScore(questions, scorable),
    integrity,
    // The battery as this candidate actually sat it, with each section's own
    // allowance. Shown so a reviewer can see "they ran out of time on the
    // quantitative section but finished the role questions", which is a
    // different fact about a person than a single overall timeout.
    plan: plan.map((entry, i) => {
      const def = getSection(entry.section);
      const sectionQuestions = assessment.questions.filter((q) => q.section === entry.section);
      const answeredCount = sectionQuestions.filter((q) => {
        const a = answersById.get(q.id);
        return Boolean(a && ((a.selectedOptions ?? []).length > 0 || (a.responseText ?? "").trim()));
      }).length;
      return {
        section: entry.section,
        label: def.label,
        scored: entry.scored,
        itemCount: sectionQuestions.length,
        answeredCount,
        durationSeconds: allowances[i] ?? entry.durationSeconds,
      };
    }),
    batteryItemCount: planTotalItems(plan),
    // Recomputed rather than read from traitProfileJson — see
    // loadAssessmentForReview for why that is safe here and deliberately
    // not safe for the marks.
    personality: traitProfile,
    questions: assessment.questions.map((q) => {
      const a = answersById.get(q.id) ?? null;
      const resolved = resolveAnswerPoints(
        questions.find((x) => x.id === q.id)!,
        a
          ? {
              questionId: q.id,
              responseText: a.responseText,
              selectedOptions: a.selectedOptions,
              autoCorrect: a.autoCorrect,
              pointsAwarded: a.pointsAwarded,
              aiScore: a.aiScore,
              overrideScore: a.overrideScore,
            }
          : null
      );
      return {
        id: q.id,
        order: q.order,
        section: q.section,
        sectionLabel: getSection(q.section).label,
        // Carried so the report can render a work-style item as a profile
        // contribution rather than as an unmarked question the reviewer
        // still has to deal with.
        scored: !isTraitItemType(q.type),
        traitKey: q.traitKey,
        bankItemId: q.bankItemId,
        type: q.type,
        typeLabel: itemTypeLabel(q.type),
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
        answer: a
          ? {
              responseText: a.responseText,
              selectedOptions: a.selectedOptions,
              autoCorrect: a.autoCorrect,
              pointsAwarded: a.pointsAwarded,
              aiScore: a.aiScore,
              aiNotes: a.aiNotes,
              overrideScore: a.overrideScore,
              overrideBy: a.overrideBy,
              timeSpentMs: a.timeSpentMs,
            }
          : null,
        resolvedPoints: resolved.points,
        scoreSource: resolved.source,
      };
    }),
  });
}

/**
 * Saves the reviewer's decision: per-answer overrides, a final score, and
 * notes.
 *
 * The final `score` is only ever written here, by a human. Auto-marking and
 * AI suggestions never touch it — that separation is what keeps "a machine
 * scored this" and "a person scored this" distinguishable in the record
 * months later, when someone asks how a candidate ended up with the number
 * they did.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(userId);
  if (!team.canInviteCandidates) {
    return NextResponse.json(
      { error: "Your access level is read-only, so you cannot score assessments." },
      { status: 403 }
    );
  }

  const assessment = await prisma.candidateAssessment.findFirst({
    where: {
      id,
      invite: { recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
    },
    select: {
      id: true,
      status: true,
      maxScore: true,
      invite: { select: { id: true, candidateName: true } },
      questions: { select: { id: true, points: true, type: true } },
    },
  });
  if (!assessment) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (assessment.status === "SENT" || assessment.status === "STARTED") {
    return NextResponse.json(
      { error: "This assessment hasn't been submitted yet, so there's nothing to score." },
      { status: 400 }
    );
  }

  let body: { overrides?: unknown; score?: unknown; reviewerNotes?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  // Scored questions only. A work-style statement is stored with points: 0,
  // so an override against one would be clamped to zero and written anyway —
  // giving a personality item an overrideScore, which is the one value that
  // would make it start counting as a mark. Leaving them out of this map
  // makes the membership check below reject them outright.
  const pointsByQuestion = new Map(
    assessment.questions.filter((q) => !isTraitItemType(q.type)).map((q) => [q.id, q.points])
  );

  const overrides = Array.isArray(body.overrides)
    ? body.overrides
        .map((raw) => {
          const o = raw as { questionId?: unknown; score?: unknown };
          const questionId = typeof o.questionId === "string" ? o.questionId : null;
          // Must belong to THIS assessment — otherwise a recruiter could
          // write a mark onto another candidate's answer row.
          if (!questionId || !pointsByQuestion.has(questionId)) return null;

          // null is a meaningful value: it CLEARS an override and falls back
          // to the auto mark or the AI suggestion. Without it a reviewer who
          // changed their mind would be stuck with their first number.
          if (o.score === null) return { questionId, score: null };

          if (typeof o.score !== "number" || !Number.isFinite(o.score)) return null;
          const max = pointsByQuestion.get(questionId)!;
          return { questionId, score: Math.min(max, Math.max(0, Math.round(o.score))) };
        })
        .filter((o): o is { questionId: string; score: number | null } => o !== null)
    : [];

  const maxTotal = assessment.maxScore ?? assessment.questions.reduce((s, q) => s + q.points, 0);
  const score =
    typeof body.score === "number" && Number.isFinite(body.score)
      ? Math.min(maxTotal, Math.max(0, Math.round(body.score)))
      : null;
  const reviewerNotes =
    typeof body.reviewerNotes === "string" ? body.reviewerNotes.trim().slice(0, 5000) || null : undefined;

  const now = new Date();

  try {
    await prisma.$transaction(async (tx) => {
      for (const o of overrides) {
        await tx.assessmentAnswer.updateMany({
          where: { questionId: o.questionId, assessmentId: id },
          data:
            o.score === null
              ? { overrideScore: null, overrideBy: null, overrideAt: null }
              : { overrideScore: o.score, overrideBy: userId, overrideAt: now },
        });
      }

      await tx.candidateAssessment.update({
        where: { id },
        data: {
          ...(reviewerNotes !== undefined ? { reviewerNotes } : {}),
          // A final score is what moves this to SCORED. Saving overrides
          // alone is a reviewer mid-way through, and must not be recorded as
          // a completed review.
          ...(score !== null
            ? { score, scoredAt: now, scoredBy: userId, status: "SCORED" }
            : {}),
        },
      });
    });
  } catch (err) {
    console.error(`Scoring assessment ${id} failed:`, err);
    logError("api/recruiter/assessments:score", err);
    return NextResponse.json({ error: "Couldn't save that review." }, { status: 500 });
  }

  if (score !== null) {
    const actorName = await resolveActorName(userId);
    await recordInviteEvent({
      inviteId: assessment.invite.id,
      type: "ASSESSMENT_SCORED",
      actorType: "RECRUITER",
      actorId: userId,
      actorName,
      message: `${actorName} scored ${assessment.invite.candidateName}'s assessment ${score}/${maxTotal}.`,
    }).catch(() => {});
  }

  return NextResponse.json({ ok: true, scored: score !== null });
}
