import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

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

  const opportunity = await prisma.opportunity.findUnique({ where: { id: report.opportunityId }, select: { submittedBy: true, title: true } });
  if (opportunity) {
    await prisma.opportunity.update({ where: { id: report.opportunityId }, data: { status: "DELETED", deletedAt: new Date() } });

    if (suspendRecruiter && opportunity.submittedBy) {
      await prisma.user.update({ where: { id: opportunity.submittedBy }, data: { suspended: true } });
      await prisma.opportunity.updateMany({
        where: { submittedBy: opportunity.submittedBy, status: "PUBLISHED" },
        data: { status: "PENDING" },
      });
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
    details: `${opportunity?.title || "unknown"}${suspendRecruiter ? " (recruiter also suspended)" : ""}`,
  });

  return NextResponse.json({ actioned: true });
}
