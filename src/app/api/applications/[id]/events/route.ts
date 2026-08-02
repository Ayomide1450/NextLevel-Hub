import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// GET /api/applications/[id]/events — the application's activity timeline.
// Visible to the candidate who owns it, or the recruiter who posted the
// opportunity it's for — same access rule as the message thread.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({
    where: { id },
    select: { userId: true, opportunity: { select: { submittedBy: true } } },
  });
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (application.userId !== userId && application.opportunity.submittedBy !== userId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const events = await prisma.applicationEvent.findMany({
    where: { applicationId: id },
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json({ events });
}
