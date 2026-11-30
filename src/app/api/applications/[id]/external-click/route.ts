import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// POST /api/applications/[id]/external-click — candidate-only, their own
// EXTERNAL application. Stamps externalApplyClickedAt the moment they leave
// for the third-party apply page, which is what arms the "Did you apply?"
// confirmation prompt on tab-refocus and on their next /app page load
// (ApplyConfirmationTrigger → ApplyConfirmationModal).
//
// Deliberately OVERWRITES any existing timestamp: a fresh click means a
// fresh departure, and the prompt should re-arm even if an earlier
// confirmation is still pending. INTERNAL applications get 409 — they're
// managed by a recruiter on-platform and there's no external page to
// return from.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({
    where: { id },
    include: { opportunity: { select: { applicationMethod: true } } },
  });
  if (!application || application.userId !== userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (application.opportunity.applicationMethod !== "EXTERNAL") {
    return NextResponse.json({ error: "Only external applications leave the site." }, { status: 409 });
  }

  const externalApplyClickedAt = new Date();
  await prisma.application.update({ where: { id }, data: { externalApplyClickedAt } });
  return NextResponse.json({ externalApplyClickedAt });
}
