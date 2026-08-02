import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// GET /api/applications/[id]/document-requests — visible to the candidate
// who owns the application or the recruiter who posted the opportunity,
// same access rule as messages/events/offer.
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

  const documentRequests = await prisma.documentRequest.findMany({ where: { applicationId: id }, orderBy: { createdAt: "desc" } });
  return NextResponse.json({ documentRequests });
}
