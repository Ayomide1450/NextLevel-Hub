import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { getRoleFamily } from "@/lib/assessment-roles";
import { isPublicLinkOpen } from "@/lib/assessment-public-link";

/**
 * What a candidate sees before they self-register on a shared link.
 *
 * Fully unauthenticated — this URL is pasted into job posts. It therefore
 * returns the minimum needed to decide whether to start: the role, the
 * company, how long it takes, and what it covers. It does NOT return the
 * template id, the question count's contents, the recruiter, or anything
 * about other candidates.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  if (!token || token.length < 32) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const limit = await checkRateLimit(`assessment-public-view:${token}`, 300, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many requests. Try again shortly." }, { status: 429 });
  }

  const link = await prisma.assessmentPublicLink.findUnique({
    where: { token },
    select: {
      companyName: true,
      enabled: true,
      maxUses: true,
      useCount: true,
      expiresAt: true,
      deletedAt: true,
      template: {
        select: {
          title: true,
          instructions: true,
          roleTitle: true,
          roleFamily: true,
          durationSeconds: true,
          reviewedAt: true,
          deletedAt: true,
          _count: { select: { questions: true } },
        },
      },
    },
  });

  if (!link || link.deletedAt) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const open = isPublicLinkOpen(link);
  const family = getRoleFamily(link.template.roleFamily);

  return NextResponse.json({
    link: {
      companyName: link.companyName,
      roleTitle: link.template.roleTitle,
      title: link.template.title,
      instructions: link.template.instructions,
      roleFamilyLabel: family.label,
      competencies: family.skills,
      durationSeconds: link.template.durationSeconds,
      questionCount: link.template._count.questions,
      open,
      // One message for every closed reason — disabled, filled up, expired,
      // template withdrawn. A candidate can't act on the difference, and
      // spelling it out would describe the company's hiring state to anyone
      // holding the URL.
      closedMessage: open
        ? null
        : "This assessment is no longer accepting responses. If you were asked to complete it, please reply to whoever sent you the link.",
    },
  });
}
