import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";
import { getTeamContext, resolveVerifiedCompany } from "@/lib/recruiter-team";
import { generateAssessment } from "@/lib/assessment-generate";
import {
  clampDurationSeconds,
  getRoleFamily,
  inferRoleFamily,
  isRoleFamily,
} from "@/lib/assessment-roles";

// An AI generation with one retry, each writing a full question set. Well
// inside the platform default but set explicitly, because the default is the
// thing that changes under you.
export const maxDuration = 60;

const MAX_JD_CHARS = 6000; // mirrors the generator's own cap — no point storing more than the prompt will use
const MAX_TITLE_CHARS = 160;

/**
 * Lists the question sets this workspace owns.
 *
 * Scoped by `visibleRecruiterIds` from getTeamContext rather than by the
 * caller's own id, so a colleague sees the templates their team built. Same
 * arrangement as every interview route — the filter lives in the query, not
 * in a per-route teammate check, which is how one of them ends up forgotten
 * and leaking another company's work.
 */
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(userId);

  const templates = await prisma.assessmentTemplate.findMany({
    where: { recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      title: true,
      roleTitle: true,
      roleFamily: true,
      durationSeconds: true,
      reviewedAt: true,
      createdAt: true,
      _count: { select: { questions: true, assessments: true, publicLinks: true } },
    },
  });

  return NextResponse.json({
    templates: templates.map((t) => ({
      ...t,
      roleFamilyLabel: getRoleFamily(t.roleFamily).label,
      questionCount: t._count.questions,
      sentCount: t._count.assessments,
      publicLinkCount: t._count.publicLinks,
    })),
  });
}

/**
 * Generates a draft question set for a role.
 *
 * The result is a DRAFT and is stored with `reviewedAt: null`. Nothing here
 * sends anything to anyone — issuing an assessment is a separate, explicit
 * call that refuses an unreviewed template. The whole authoring model is "AI
 * writes, human approves", because this output goes in front of a stranger
 * whose job application depends on it.
 */
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Company verification is required to generate, not just to send. The
  // generation itself is the expensive, abusable part — an unverified account
  // must not be able to use this as a free question generator.
  const company = await resolveVerifiedCompany(userId);
  if (!company.ok) {
    return NextResponse.json(
      {
        error:
          company.reason === "NOT_RECRUITER"
            ? "Only recruiter accounts can build assessments."
            : "Your company needs to be verified before you can build an assessment.",
      },
      { status: 403 }
    );
  }

  const team = await getTeamContext(userId);
  if (!team.canInviteCandidates) {
    return NextResponse.json(
      { error: "Your access level is read-only, so you cannot build assessments." },
      { status: 403 }
    );
  }

  // Each call is one or two AI generations. Rate-limited per user rather than
  // per IP: the cost is ours, and the account is the thing that incurs it.
  const limit = await checkRateLimit(`assessment-generate:${userId}`, 20, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: "You've generated a lot of assessments in the last hour. Try again shortly.",
        retryAfterMs: limit.retryAfterMs,
      },
      { status: 429 }
    );
  }

  let body: {
    roleTitle?: unknown;
    jobDescription?: unknown;
    roleFamily?: unknown;
    experienceLevel?: unknown;
    difficulty?: unknown;
    durationSeconds?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const roleTitle = typeof body.roleTitle === "string" ? body.roleTitle.trim() : "";
  if (!roleTitle) return NextResponse.json({ error: "A role title is required." }, { status: 400 });
  if (roleTitle.length > MAX_TITLE_CHARS) {
    return NextResponse.json({ error: "That role title is too long." }, { status: 400 });
  }

  const jobDescription =
    typeof body.jobDescription === "string" ? body.jobDescription.trim().slice(0, MAX_JD_CHARS) : "";

  // The family is a SUGGESTION the recruiter can override — inferRoleFamily
  // runs only when they didn't choose one. A recruiter must always be able to
  // say "this is actually a data role", because they know and we are guessing.
  const roleFamily =
    typeof body.roleFamily === "string" && isRoleFamily(body.roleFamily)
      ? body.roleFamily
      : inferRoleFamily(roleTitle, jobDescription);

  const family = getRoleFamily(roleFamily);
  const durationSeconds =
    typeof body.durationSeconds === "number"
      ? clampDurationSeconds(body.durationSeconds)
      : family.defaultDurationSeconds;

  const experienceLevel =
    typeof body.experienceLevel === "string" ? body.experienceLevel.trim().slice(0, 60) : null;
  const difficulty = typeof body.difficulty === "string" ? body.difficulty.trim().toUpperCase() : null;

  try {
    const generated = await generateAssessment({
      roleTitle,
      jobDescription,
      experienceLevel,
      difficulty,
      roleFamily,
    });

    const template = await prisma.$transaction(async (tx) => {
      const created = await tx.assessmentTemplate.create({
        data: {
          // Owned by the workspace owner, not the teammate who pressed the
          // button — the same rule resolveCompanySender applies to outgoing
          // mail, so a template survives that colleague leaving the team.
          recruiterId: company.ownerRecruiterId,
          companyName: company.companyName,
          title: generated.title.slice(0, MAX_TITLE_CHARS),
          instructions: generated.instructions,
          roleTitle,
          jobDescription,
          experienceLevel,
          difficulty,
          roleFamily,
          durationSeconds,
        },
        select: { id: true },
      });

      await tx.assessmentQuestion.createMany({
        data: generated.questions.map((q) => ({
          templateId: created.id,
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

    return NextResponse.json({ templateId: template.id, reviewRequired: true }, { status: 201 });
  } catch (err) {
    console.error("Assessment generation failed:", err);
    logError("api/recruiter/assessment-templates:generate", err);
    // The generator throws rather than returning a half-built test, and the
    // recruiter is watching — an error they can retry beats a template with
    // four questions where the mix says seven, which would go out as a
    // shorter test than everyone else sat.
    return NextResponse.json(
      {
        error:
          "The assessment couldn't be generated just now. Try again — or adjust the role title and job description if it keeps failing.",
      },
      { status: 502 }
    );
  }
}
