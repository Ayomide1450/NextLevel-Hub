import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { notifyInterviewAccepted } from "@/lib/application-notify";

// POST /api/applications/[id]/interview/accept — candidate confirms a
// recruiter-proposed interview time. Only meaningful while a time is
// actually proposed (interviewScheduledAt set) and not already confirmed.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({
    where: { id },
    include: { opportunity: { select: { title: true, submittedBy: true } }, user: { select: { name: true, email: true } } },
  });
  if (!application || application.userId !== userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!application.interviewScheduledAt) {
    return NextResponse.json({ error: "There's no interview time to confirm." }, { status: 400 });
  }
  if (application.interviewConfirmedAt) {
    return NextResponse.json({ error: "This interview time is already confirmed." }, { status: 400 });
  }

  const interviewConfirmedAt = new Date();
  await prisma.application.update({ where: { id }, data: { interviewConfirmedAt } });

  if (application.opportunity.submittedBy) {
    notifyInterviewAccepted(
      application.opportunity.submittedBy,
      application.user.name || application.user.email,
      application.opportunity.title,
      id
    ).catch(() => {});
  }

  return NextResponse.json({ interviewConfirmedAt });
}
