import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// PATCH /api/applications/[id] — { status?, notes? }
// CRITICAL: status can only ever be set here for EXTERNAL applications —
// those are self-tracked by the candidate since no recruiter manages them
// on-platform. For INTERNAL applications, status is exclusively controlled
// by the recruiter (see /api/recruiter/applications/[id]/update) — a
// candidate must never be able to set their own stage on a real pipeline.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({ where: { id }, include: { opportunity: { select: { applicationMethod: true } } } });
  if (!application || application.userId !== userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const body = await request.json();
  const data: Record<string, unknown> = {};
  if (body.notes !== undefined) data.notes = body.notes;
  if (body.status !== undefined) {
    if (application.opportunity.applicationMethod === "INTERNAL") {
      return NextResponse.json(
        { error: "This application is managed by the recruiter — only they can update its status." },
        { status: 403 }
      );
    }
    data.status = body.status;
    // Whatever path records APPLIED — this PATCH, the modal's Yes button,
    // or the user's own dropdown on the applications list — the "Did you
    // apply?" prompt has answered itself, so disarm it in the same write.
    if (body.status === "APPLIED") data.externalApplyClickedAt = null;
  }
  // Arms/disarms the "Did you apply?" prompt: the modal sends
  // clearExternalApplyClickedAt: true on Yes/No (not on "Remind me later",
  // which leaves the timestamp set). Only ever clearable, never settable
  // from here — setting it is exclusively POST .../external-click's job,
  // so a stale prompt can't be re-armed by an unrelated PATCH.
  if (body.clearExternalApplyClickedAt === true) {
    data.externalApplyClickedAt = null;
  }

  const updated = await prisma.application.update({ where: { id }, data });
  return NextResponse.json(updated);
}
