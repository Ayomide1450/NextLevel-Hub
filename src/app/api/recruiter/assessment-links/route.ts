import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getTeamContext, resolveVerifiedCompany } from "@/lib/recruiter-team";
import { generatePublicLinkToken, isPublicLinkOpen } from "@/lib/assessment-public-link";

function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz";
}

/** Every shared link this workspace has created, with its live state. */
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(userId);

  const links = await prisma.assessmentPublicLink.findMany({
    where: { recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      token: true,
      enabled: true,
      maxUses: true,
      useCount: true,
      expiresAt: true,
      createdAt: true,
      template: {
        select: { id: true, title: true, roleTitle: true, reviewedAt: true, deletedAt: true },
      },
      _count: { select: { assessments: true } },
    },
  });

  return NextResponse.json({
    links: links.map((l) => ({
      id: l.id,
      url: `${appUrl()}/assessment/apply/${l.token}`,
      enabled: l.enabled,
      maxUses: l.maxUses,
      useCount: l.useCount,
      expiresAt: l.expiresAt,
      createdAt: l.createdAt,
      template: { id: l.template.id, title: l.template.title, roleTitle: l.template.roleTitle },
      // Computed, not stored: a link can be closed by its own expiry or by
      // its template being withdrawn, and the recruiter needs to see that
      // the URL in their job post has stopped working.
      open: isPublicLinkOpen(l),
      submissionCount: l._count.assessments,
    })),
    canManage: team.canInviteCandidates,
  });
}

/**
 * Creates a shareable link for a reviewed template.
 *
 * Requires the template to be approved, for the same reason the send route
 * does — a public URL serving unreviewed AI questions is the worst version
 * of this feature.
 *
 * Also requires an explicit stop condition. A link with neither a use cap
 * nor an expiry is an unauthenticated endpoint that creates rows and sends
 * email, left open forever, long after the vacancy is filled and the
 * recruiter has stopped thinking about it. Making the recruiter choose one
 * is a small friction that removes an entire category of problem.
 */
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const company = await resolveVerifiedCompany(userId);
  if (!company.ok) {
    return NextResponse.json(
      {
        error:
          company.reason === "NOT_RECRUITER"
            ? "Only recruiter accounts can share assessments."
            : "Your company needs to be verified before you can share an assessment link.",
      },
      { status: 403 }
    );
  }

  const team = await getTeamContext(userId);
  if (!team.canInviteCandidates) {
    return NextResponse.json({ error: "Your access level is read-only." }, { status: 403 });
  }

  let body: { templateId?: unknown; maxUses?: unknown; expiresAt?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const templateId = typeof body.templateId === "string" ? body.templateId : "";
  if (!templateId) return NextResponse.json({ error: "Pick an assessment to share." }, { status: 400 });

  const template = await prisma.assessmentTemplate.findFirst({
    where: { id: templateId, recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
    select: { id: true, reviewedAt: true, _count: { select: { questions: true } } },
  });
  if (!template) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (!template.reviewedAt) {
    return NextResponse.json(
      {
        error:
          "Review and approve this assessment before sharing it publicly. The questions are AI-generated and nobody has checked them yet.",
      },
      { status: 400 }
    );
  }
  if (template._count.questions === 0) {
    return NextResponse.json({ error: "This assessment has no questions." }, { status: 400 });
  }

  const maxUses =
    typeof body.maxUses === "number" && Number.isInteger(body.maxUses) && body.maxUses > 0
      ? Math.min(1000, body.maxUses)
      : null;

  const expiresAt = typeof body.expiresAt === "string" && body.expiresAt ? new Date(body.expiresAt) : null;
  if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())) {
    return NextResponse.json({ error: "That expiry date is in the past." }, { status: 400 });
  }

  if (maxUses === null && expiresAt === null) {
    return NextResponse.json(
      {
        error:
          "Set a response limit or an expiry date. A public link with neither stays open indefinitely, including long after the role is filled.",
      },
      { status: 400 }
    );
  }

  const link = await prisma.assessmentPublicLink.create({
    data: {
      // Owned by the workspace owner, not the teammate who created it, so
      // the link outlives that colleague leaving — same rule as templates.
      recruiterId: company.ownerRecruiterId,
      companyName: company.companyName,
      token: generatePublicLinkToken(),
      templateId: template.id,
      maxUses,
      expiresAt,
    },
    select: { id: true, token: true },
  });

  return NextResponse.json(
    { id: link.id, url: `${appUrl()}/assessment/apply/${link.token}` },
    { status: 201 }
  );
}
