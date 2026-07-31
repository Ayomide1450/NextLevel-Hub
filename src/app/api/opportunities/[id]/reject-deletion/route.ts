import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { assertValidDeletionTransition, buildDeletionUpdate, InvalidDeletionTransition } from "@/lib/deletion-workflow";
import { logError } from "@/lib/error-log";
import { logAdminAction } from "@/lib/admin-audit";

// POST — MANAGER+ can reject a deletion request at either stage, reverting it to published.
// Previously this had NO status check at all — it would happily "reject" an
// already-published opportunity that was never in the deletion flow. Now
// validated the same way as every other transition here.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Manager rank or higher required." }, { status: 403 });

  const existing = await prisma.opportunity.findUnique({ where: { id }, select: { status: true } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    assertValidDeletionTransition(existing.status, "reject");
  } catch (err) {
    if (err instanceof InvalidDeletionTransition) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("Unexpected error rejecting opportunity deletion:", err);
    logError("api/opportunities/[id]/reject-deletion", err);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }

  const updated = await prisma.opportunity.update({
    where: { id },
    data: buildDeletionUpdate("reject", admin.id),
  });
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "REJECT_DELETE_OPPORTUNITY", targetType: "Opportunity", targetId: id, details: updated.title });
  return NextResponse.json({ opportunity: updated });
}
