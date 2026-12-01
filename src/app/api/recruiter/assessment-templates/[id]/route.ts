import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getTeamContext } from "@/lib/recruiter-team";
import { logError } from "@/lib/error-log";
import { clampDurationSeconds, getRoleFamily, questionCountFor } from "@/lib/assessment-roles";
import { validateQuestion, validateQuestionSet } from "@/lib/assessment-questions";
import { getSection, planTotalItems, planTotalSeconds } from "@/lib/assessment-sections";
import { planForTemplate } from "@/lib/assessment-attempt";

const MAX_TITLE_CHARS = 160;

/**
 * Loads one template for review, ANSWER KEYS INCLUDED.
 *
 * This is the recruiter's editor, so it deliberately returns what
 * toCandidateQuestion strips — correctOptions, expectedAnswer, rubric. The
 * reviewer cannot approve a test they can't see the answers to. Guarded by
 * the team filter below; there is no candidate-reachable path to this route.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(userId);

  const template = await prisma.assessmentTemplate.findFirst({
    where: { id, recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
    include: { questions: { orderBy: { order: "asc" } } },
  });
  if (!template) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const family = getRoleFamily(template.roleFamily);
  const plan = planForTemplate(template);

  return NextResponse.json({
    template: {
      id: template.id,
      title: template.title,
      instructions: template.instructions,
      roleTitle: template.roleTitle,
      jobDescription: template.jobDescription,
      experienceLevel: template.experienceLevel,
      difficulty: template.difficulty,
      roleFamily: template.roleFamily,
      roleFamilyLabel: family.label,
      durationSeconds: template.durationSeconds,
      sections: template.sections,
      reviewedAt: template.reviewedAt,
      createdAt: template.createdAt,
      questions: template.questions,
    },
    // Shown alongside the editor so a recruiter removing questions can see
    // they're drifting from the mix this role family defines.
    expectedQuestionCount: questionCountFor(family),
    competencies: family.skills,
    // The whole battery, so the review page can be honest that the
    // questions below are only the ROLE section. A recruiter who approves a
    // template believing it is the entire test will be surprised by the
    // candidate's experience and by the length of it.
    plan: plan.map((entry) => {
      const def = getSection(entry.section);
      return {
        section: entry.section,
        label: def.label,
        hint: def.hint,
        itemCount: entry.itemCount,
        durationSeconds: entry.durationSeconds,
        scored: entry.scored,
        // Only the role section is reviewable here — the rest are fixed
        // banks in the repo, which is also why they need no approval.
        aiGenerated: def.aiGenerated,
      };
    }),
    batteryItemCount: planTotalItems(plan),
    batterySeconds: planTotalSeconds(plan),
    canEdit: team.canInviteCandidates,
  });
}

type QuestionEdit = {
  id?: unknown;
  order?: unknown;
  type?: unknown;
  prompt?: unknown;
  codeSnippet?: unknown;
  language?: unknown;
  options?: unknown;
  correctOptions?: unknown;
  expectedAnswer?: unknown;
  rubric?: unknown;
  points?: unknown;
  skill?: unknown;
};

function normalizeEdit(raw: QuestionEdit, order: number) {
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    order,
    type: typeof raw.type === "string" ? raw.type.toUpperCase() : "",
    prompt: typeof raw.prompt === "string" ? raw.prompt.trim() : "",
    codeSnippet: str(raw.codeSnippet),
    language: str(raw.language),
    options: Array.isArray(raw.options)
      ? raw.options.map((o) => (typeof o === "string" ? o.trim() : "")).filter((o) => o.length > 0)
      : [],
    correctOptions: Array.isArray(raw.correctOptions)
      ? [
          ...new Set(
            raw.correctOptions
              .map((i) => (typeof i === "number" ? Math.trunc(i) : Number.NaN))
              .filter((i) => Number.isInteger(i))
          ),
        ]
      : [],
    expectedAnswer: str(raw.expectedAnswer),
    rubric: str(raw.rubric),
    points: typeof raw.points === "number" && Number.isInteger(raw.points) ? raw.points : 10,
    skill: str(raw.skill),
  };
}

/**
 * Saves a recruiter's edits and, optionally, marks the template reviewed.
 *
 * Two things this enforces:
 *
 * 1. **Edits are validated exactly as hard as AI output is.** The same
 *    validateQuestion runs over a human's edits — a recruiter is just as
 *    capable of saving an MCQ with every option marked correct, and the
 *    candidate on the other end is equally stuck with it.
 * 2. **Approving is a distinct, deliberate act** (`markReviewed: true`), not
 *    a side effect of saving. Autosaving a draft into an approved state is
 *    how an unreviewed test reaches a stranger.
 *
 * The question set is REPLACED rather than patched row-by-row. Reordering and
 * deleting through individual patches needs a diff that gets the unique
 * (templateId, order) index wrong in at least one edge case; a replace inside
 * a transaction cannot. Candidate snapshots are unaffected by design — they
 * were copied at send time, which is the entire point of the copy.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(userId);
  if (!team.canInviteCandidates) {
    return NextResponse.json({ error: "Your access level is read-only." }, { status: 403 });
  }

  const template = await prisma.assessmentTemplate.findFirst({
    where: { id, recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
    select: { id: true },
  });
  if (!template) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let body: {
    title?: unknown;
    instructions?: unknown;
    durationSeconds?: unknown;
    questions?: unknown;
    markReviewed?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const data: Record<string, unknown> = {};
  if (typeof body.title === "string" && body.title.trim()) {
    data.title = body.title.trim().slice(0, MAX_TITLE_CHARS);
  }
  if (typeof body.instructions === "string" && body.instructions.trim()) {
    data.instructions = body.instructions.trim();
  }
  if (typeof body.durationSeconds === "number") {
    data.durationSeconds = clampDurationSeconds(body.durationSeconds);
  }

  const questions = Array.isArray(body.questions)
    ? (body.questions as QuestionEdit[]).map((q, i) => normalizeEdit(q, i + 1))
    : null;

  if (questions) {
    const result = validateQuestionSet(questions);
    if (!result.ok) {
      // Every problem, not just the first — a recruiter fixing a test should
      // see all of it at once.
      return NextResponse.json(
        {
          error: "Some questions can't be saved yet.",
          problems: result.problems.map((p) => ({
            questionNumber: p.index < 0 ? null : p.index + 1,
            reason: p.reason,
          })),
        },
        { status: 400 }
      );
    }
  }

  if (body.markReviewed === true) {
    // Reviewing an empty or broken set would approve nothing into existence.
    const finalQuestions =
      questions ??
      (await prisma.assessmentQuestion.findMany({
        where: { templateId: id },
        orderBy: { order: "asc" },
      }));
    if (finalQuestions.length === 0) {
      return NextResponse.json(
        { error: "This assessment has no questions, so there is nothing to approve." },
        { status: 400 }
      );
    }
    const stillValid = finalQuestions.every((q) => validateQuestion(q).ok);
    if (!stillValid) {
      return NextResponse.json(
        { error: "Fix the problems in the questions before approving this assessment." },
        { status: 400 }
      );
    }
    data.reviewedAt = new Date();
    data.reviewedBy = userId;
  } else if (questions) {
    // Replacing the questions REVOKES approval. `reviewedAt` is the single
    // gate the send and public-link routes check, so leaving it set here
    // meant an approved template could have its entire question set swapped
    // out and then sent to a stranger with nobody having read the new one —
    // which is precisely the thing that gate exists to prevent. Approving
    // and editing in one request still works: pass markReviewed with the
    // questions, and the branch above runs instead.
    data.reviewedAt = null;
    data.reviewedBy = null;
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (questions) {
        await tx.assessmentQuestion.deleteMany({ where: { templateId: id } });
        await tx.assessmentQuestion.createMany({
          // section: "ROLE" explicitly — a template only ever holds role
          // questions, and relying on the column default here would mean a
          // future default change silently reclassified every edit.
          data: questions.map((q) => ({ ...q, templateId: id, section: "ROLE" as const })),
        });
      }
      if (Object.keys(data).length > 0) {
        await tx.assessmentTemplate.update({ where: { id }, data });
      }
    });
  } catch (err) {
    console.error(`Saving assessment template ${id} failed:`, err);
    logError("api/recruiter/assessment-templates:patch", err);
    return NextResponse.json({ error: "Couldn't save those changes." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, reviewed: body.markReviewed === true });
}

/**
 * Soft-deletes a template.
 *
 * Soft, never hard — the app's standing convention, and here it is
 * load-bearing: CandidateAssessment.templateId is SetNull on delete, but the
 * template still carries the job description and competency list that
 * explain why a candidate was asked what they were asked. Destroying that
 * would destroy the job-relatedness record behind every assessment it ever
 * produced.
 *
 * Public links are disabled in the same breath. A live link pointing at a
 * deleted template is a URL in a job post that silently stops working, and
 * the recruiter who deleted the template is the last person who would notice.
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(userId);
  if (!team.canInviteCandidates) {
    return NextResponse.json({ error: "Your access level is read-only." }, { status: 403 });
  }

  const template = await prisma.assessmentTemplate.findFirst({
    where: { id, recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
    select: { id: true },
  });
  if (!template) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const now = new Date();
  await prisma.$transaction([
    prisma.assessmentTemplate.update({ where: { id }, data: { deletedAt: now } }),
    prisma.assessmentPublicLink.updateMany({
      where: { templateId: id, deletedAt: null },
      data: { enabled: false },
    }),
  ]);

  return NextResponse.json({ ok: true });
}
