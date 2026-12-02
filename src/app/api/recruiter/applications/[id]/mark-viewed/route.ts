import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getApplicantAccess, canManageApplicantsOf } from "@/lib/recruiter-applicant-access";
import { notifyApplicationViewed } from "@/lib/application-notify";
import { checkRateLimit } from "@/lib/rate-limit";

// POST /api/recruiter/applications/[id]/mark-viewed — fired client-side the
// first time a recruiter expands an applicant's card (see ApplicantRow.tsx).
// One-shot and idempotent: a second call once viewedAt is already set is a
// silent no-op, so the candidate only ever gets the one notification, not
// one per reopen while the recruiter is reviewing.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({
    where: { id },
    include: { opportunity: { select: { title: true, organization: true, submittedBy: true } } },
  });
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const access = await getApplicantAccess(userId);
  if (!canManageApplicantsOf(application.opportunity.submittedBy, access)) {
    return NextResponse.json({ error: "Forbidden — you can only view applicants for postings in your workspace." }, { status: 403 });
  }

  const { allowed, retryAfterMs } = await checkRateLimit(`app-mark-viewed:${userId}`, 60, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  if (application.viewedAt) {
    return NextResponse.json({ viewedAt: application.viewedAt });
  }

  const viewedAt = new Date();
  await prisma.application.update({ where: { id }, data: { viewedAt } });
  notifyApplicationViewed(application.userId, application.opportunity.title, application.opportunity.organization, id).catch(() => {});

  return NextResponse.json({ viewedAt });
}
