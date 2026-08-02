import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { notifyOfferAccepted } from "@/lib/application-notify";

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
    return NextResponse.json({ error: "There's no pending offer to accept." }, { status: 400 });
  }

  const now = new Date();
  await prisma.offer.update({ where: { id: offer.id }, data: { status: "ACCEPTED", respondedAt: now } });
  // Same acceptedAt semantics as a recruiter directly moving an application
  // to ACCEPTED (see the schema's own comment on that field) — this is just
  // a second path into the same terminal state.
  await prisma.application.update({
    where: { id },
    data: { status: "ACCEPTED", ...(application.status !== "ACCEPTED" ? { acceptedAt: now } : {}) },
  });

  if (application.opportunity.submittedBy) {
    notifyOfferAccepted(application.opportunity.submittedBy, application.user.name || application.user.email, application.opportunity.title, id).catch(() => {});
  }

  return NextResponse.json({ accepted: true });
}
