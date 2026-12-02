import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getApplicantAccess, canManageApplicantsOf } from "@/lib/recruiter-applicant-access";
import { deleteApplicationCompletely } from "@/lib/application-deletion";
import { logAdminAction } from "@/lib/admin-audit";
import { checkRateLimit } from "@/lib/rate-limit";

// POST /api/recruiter/applications/[id]/delete — remove an applicant entirely.
//
// A hard delete, deliberately, and the only one on the recruiter surface.
// Everything else here soft-deletes because the obvious mistake is removing
// the wrong row. This exists for the case where that isn't enough: the
// candidate should not be in the pipeline at all, and a row still carrying
// their name and email does not satisfy "delete them".
//
// Rate-limited despite being recruiter-initiated — an irreversible loop over
// a whole pipeline is exactly the thing a stray script should not be able to
// do at full speed.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({
    where: { id },
    include: {
      opportunity: { select: { title: true, submittedBy: true } },
      user: { select: { name: true, email: true } },
    },
  });
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const access = await getApplicantAccess(userId);
  if (!canManageApplicantsOf(application.opportunity.submittedBy, access)) {
    return NextResponse.json(
      { error: "Forbidden — you can only delete applicants for postings in your workspace." },
      { status: 403 }
    );
  }

  const { allowed, retryAfterMs } = await checkRateLimit(`app-delete:${userId}`, 20, 60 * 60_000);
  if (!allowed) {
    return NextResponse.json(
      { error: "You're deleting too quickly — slow down a bit.", retryAfterMs },
      { status: 429 }
    );
  }

  // The deletion erases the candidate's own trail, so the record that it
  // happened has to live somewhere that is NOT about to be deleted. Written
  // before the delete: afterwards there is nothing left to describe.
  // AdminAuditLog stores plain strings precisely so attribution survives the
  // subject being gone.
  const actor = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, email: true },
  });

  await logAdminAction({
    adminId: userId,
    // The ACTOR, not the subject — the whole value of this row is answering
    // "who deleted them", and the subject is about to stop existing.
    adminName: actor?.name || actor?.email || "A recruiter",
    action: "recruiter.applicant.delete",
    targetType: "Application",
    targetId: id,
    details: `Deleted applicant ${application.user.email} from "${application.opportunity.title}" — all interviews, answers, messages and documents removed`,
  }).catch(() => {});

  const result = await deleteApplicationCompletely(id);
  if (!result) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json(result);
}
