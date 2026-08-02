import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { notifyInterviewDeclined } from "@/lib/application-notify";

// POST /api/applications/[id]/interview/decline — candidate can't make the
// proposed time. Clears the proposal back to "not scheduled" (interviewRound
// stays put — the recruiter proposes a fresh time for the SAME round, not a
// new one) rather than leaving a stale time on the record; the recruiter is
// notified and expected to propose a new one, coordinated via the existing
// message thread since this isn't a full scheduling-negotiation feature.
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
    return NextResponse.json({ error: "There's no interview time to decline." }, { status: 400 });
  }
  if (application.interviewConfirmedAt) {
    return NextResponse.json({ error: "You've already confirmed this interview time." }, { status: 400 });
  }

  await prisma.application.update({
    where: { id },
    data: { interviewScheduledAt: null, interviewRoomName: null, interviewConfirmedAt: null },
  });

  if (application.opportunity.submittedBy) {
    notifyInterviewDeclined(
      application.opportunity.submittedBy,
      application.user.name || application.user.email,
      application.opportunity.title,
      id
    ).catch(() => {});
  }

  return NextResponse.json({ declined: true });
}
