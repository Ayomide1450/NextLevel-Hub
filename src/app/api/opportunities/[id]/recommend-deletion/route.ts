import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { assertValidDeletionTransition, buildDeletionUpdate, InvalidDeletionTransition } from "@/lib/deletion-workflow";
import { logError } from "@/lib/error-log";
import { logAdminAction } from "@/lib/admin-audit";

// POST — MANAGER+ reviews a STAFF deletion request and recommends it onward to MASTER.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Manager rank or higher required." }, { status: 403 });

  const existing = await prisma.opportunity.findUnique({ where: { id }, select: { status: true } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    assertValidDeletionTransition(existing.status, "recommend");
  } catch (err) {
    if (err instanceof InvalidDeletionTransition) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("Unexpected error recommending opportunity deletion:", err);
    logError("api/opportunities/[id]/recommend-deletion", err);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }

  const updated = await prisma.opportunity.update({
    where: { id },
    data: buildDeletionUpdate("recommend", admin.id),
  });
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "RECOMMEND_DELETE_OPPORTUNITY", targetType: "Opportunity", targetId: id, details: updated.title });
  return NextResponse.json({ opportunity: updated });
}
