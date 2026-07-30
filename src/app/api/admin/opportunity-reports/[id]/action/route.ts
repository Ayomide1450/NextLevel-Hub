import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank } from "@/lib/admin-roles";
import { logAdminAction } from "@/lib/admin-audit";
import { assertValidDeletionTransition, buildDeletionUpdate, InvalidDeletionTransition } from "@/lib/deletion-workflow";

// POST /api/admin/opportunity-reports/[id]/action — { suspendRecruiter }
// "Actioning" a report soft-deletes the listing, and optionally suspends
// the recruiter who posted it (which also pulls their other PUBLISHED
// listings back into review — same protection built for manual suspension).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const report = await prisma.opportunityReport.findUnique({ where: { id } });
  if (!report || report.status !== "PENDING") {
    return NextResponse.json({ error: "This report is no longer pending." }, { status: 400 });
  }

  const { suspendRecruiter } = await request.json();

  const opportunity = await prisma.opportunity.findUnique({ where: { id: report.opportunityId }, select: { submittedBy: true, title: true, status: true } });
  let suspensionRequested = false;
  let deletionRequested = false;
  if (opportunity) {
    // Immediate deletion is a Master+-only action everywhere else in the app
    // (the 3-tier request->recommend->approve chain) — a Staff/Manager admin
    // actioning a report must go through that same chain rather than
    // soft-deleting the listing on the spot, mirroring the recruiter
    // suspension handling directly below.
    if (hasAdminRank(admin.role, "MASTER")) {
      await prisma.opportunity.update({ where: { id: report.opportunityId }, data: { status: "DELETED", deletedAt: new Date() } });
    } else {
      try {
        assertValidDeletionTransition(opportunity.status, "request");
        await prisma.opportunity.update({ where: { id: report.opportunityId }, data: buildDeletionUpdate("request", admin.id) });
        deletionRequested = true;
      } catch (err) {
        if (!(err instanceof InvalidDeletionTransition)) throw err;
        // Not currently PUBLISHED (already pending/recommended/deleted) —
        // nothing to request, but don't block resolving the report over it.
      }
    }

    if (suspendRecruiter && opportunity.submittedBy) {
      // Suspending a user is a Master+-only immediate action everywhere else
      // in the app (see /api/admin/users/[id]/security) — a Staff/Manager
      // admin actioning a report must go through the same SecurityActionRequest
      // approval chain rather than suspending the recruiter on the spot.
      if (hasAdminRank(admin.role, "MASTER")) {
        await prisma.user.update({ where: { id: opportunity.submittedBy }, data: { suspended: true } });
        await prisma.opportunity.updateMany({
          where: { submittedBy: opportunity.submittedBy, status: "PUBLISHED" },
          data: { status: "PENDING" },
        });
      } else {
        const existingPending = await prisma.securityActionRequest.findFirst({
          where: { targetUserId: opportunity.submittedBy, action: "suspend", status: "PENDING" },
        });
        if (!existingPending) {
          await prisma.securityActionRequest.create({
            data: {
              targetUserId: opportunity.submittedBy,
              action: "suspend",
              reason: `Reported opportunity: ${opportunity.title}`,
              requestedById: admin.id,
              requestedByName: admin.name,
            },
          });
        }
        suspensionRequested = true;
      }
    }
  }

  await prisma.opportunityReport.update({
    where: { id },
    data: { status: "ACTIONED", reviewedById: admin.id, reviewedByName: admin.name, reviewedAt: new Date() },
  });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "ACTION_OPPORTUNITY_REPORT",
    targetType: "Opportunity",
    targetId: report.opportunityId,
    details: `${opportunity?.title || "unknown"}${deletionRequested ? " (deletion requested — pending Master approval)" : ""}${suspendRecruiter ? (suspensionRequested ? " (recruiter suspension requested — pending Master approval)" : " (recruiter also suspended)") : ""}`,
  });

  return NextResponse.json({ actioned: true, suspensionRequested, deletionRequested });
}
