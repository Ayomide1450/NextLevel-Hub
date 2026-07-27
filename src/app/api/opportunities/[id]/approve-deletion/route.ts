import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { assertValidDeletionTransition, InvalidDeletionTransition } from "@/lib/deletion-workflow";
import { logAdminAction } from "@/lib/admin-audit";
import { logError } from "@/lib/error-log";

// POST — MASTER only, final approval. This is the ONLY step that actually deletes the row.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Master Admin only." }, { status: 403 });

  const existing = await prisma.opportunity.findUnique({ where: { id }, select: { status: true, title: true } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    assertValidDeletionTransition(existing.status, "approve");
  } catch (err) {
    if (err instanceof InvalidDeletionTransition) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("Unexpected error approving opportunity deletion:", err);
    logError("api/opportunities/[id]/approve-deletion", err);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }

  await prisma.opportunity.update({ where: { id }, data: { status: "DELETED", deletedAt: new Date() } });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "APPROVE_OPPORTUNITY_DELETION",
    targetType: "Opportunity",
    targetId: id,
    details: existing.title,
  });

  return NextResponse.json({ deleted: true });
}
