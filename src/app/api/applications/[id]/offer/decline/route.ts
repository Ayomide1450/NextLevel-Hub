import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { notifyOfferDeclined } from "@/lib/application-notify";

// POST /api/applications/[id]/offer/decline — deliberately does NOT touch
// Application.status. "Declined the offer" and "rejected by the recruiter"
// are different things with no existing status value for the former, and
// inventing one is out of scope here — the recruiter sees the decline (via
// notification + the offer's own status) and decides what happens next,
// e.g. moving the application to REJECTED themselves or making a revised offer.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({
    where: { id },
    include: { opportunity: { select: { title: true, submittedBy: true } }, user: { select: { name: true, email: true } } },
  });
  if (!application || application.userId !== userId) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const offer = await prisma.offer.findFirst({ where: { applicationId: id }, orderBy: { createdAt: "desc" } });
  if (!offer || offer.status !== "PENDING") {
    return NextResponse.json({ error: "There's no pending offer to decline." }, { status: 400 });
  }

  await prisma.offer.update({ where: { id: offer.id }, data: { status: "DECLINED", respondedAt: new Date() } });

  if (application.opportunity.submittedBy) {
    notifyOfferDeclined(application.opportunity.submittedBy, application.user.name || application.user.email, application.opportunity.title, id).catch(() => {});
  }

  return NextResponse.json({ declined: true });
}
