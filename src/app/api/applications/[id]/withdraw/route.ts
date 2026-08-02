import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { notifyApplicationWithdrawn } from "@/lib/application-notify";

const TERMINAL_STATUSES = ["ACCEPTED", "REJECTED"];

// POST /api/applications/[id]/withdraw — candidate-only, their own
// application. Deliberately allowed on any non-terminal status, INTERNAL
// or EXTERNAL alike — a candidate should be able to say "I'm no longer
// pursuing this" regardless of how far along it is, right up until a final
// decision has actually been made.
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
  if (application.withdrawnAt) {
    return NextResponse.json({ error: "This application has already been withdrawn." }, { status: 400 });
  }
  if (TERMINAL_STATUSES.includes(application.status)) {
    return NextResponse.json({ error: "This application has already reached a final decision and can't be withdrawn." }, { status: 400 });
  }

  const withdrawnAt = new Date();
  await prisma.application.update({ where: { id }, data: { withdrawnAt } });

  // Only meaningful to tell a recruiter — an EXTERNAL/self-tracked
  // application has no recruiter on this platform managing it.
  if (application.opportunity.submittedBy) {
    notifyApplicationWithdrawn(
      application.opportunity.submittedBy,
      application.user.name || application.user.email,
      application.opportunity.title,
      id
    ).catch(() => {});
  }

  return NextResponse.json({ withdrawnAt });
}
