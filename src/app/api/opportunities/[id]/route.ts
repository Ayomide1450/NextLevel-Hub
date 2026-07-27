import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { assertValidDeletionTransition, buildDeletionUpdate, InvalidDeletionTransition } from "@/lib/deletion-workflow";
import { logAdminAction } from "@/lib/admin-audit";
import { updateOpportunityEmbedding } from "@/lib/vector-search";
import { logError } from "@/lib/error-log";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const opportunity = await prisma.opportunity.findUnique({ where: { id } });
  if (!opportunity) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json(opportunity);
}

// Admin-only (STAFF+): update an opportunity
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const { deadline, ...rest } = body;
  const updated = await prisma.opportunity.update({
    where: { id },
    data: { ...rest, deadline: deadline ? new Date(deadline) : null },
  });
  updateOpportunityEmbedding(id).catch(() => {});
  return NextResponse.json(updated);
}

// Admin-only (STAFF+): REQUEST deletion — does not delete anything yet.
// This is step 1 of the three-tier approval chain: STAFF requests ->
// MANAGER recommends -> MASTER approves (see /admin/deletion-requests).
// A STAFF member cannot delete anything unilaterally by design.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const existing = await prisma.opportunity.findUnique({ where: { id }, select: { status: true, title: true } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Web Master (the actual site owner) is the one deliberate exception to
  // "no single admin can unilaterally delete" — everyone else, including
  // Master, still goes through request -> recommend -> approve.
  if (admin.role === "WEB_MASTER") {
    await prisma.opportunity.update({ where: { id }, data: { status: "DELETED", deletedAt: new Date() } });
    logAdminAction({
      adminId: admin.id,
      adminName: admin.name,
      action: "WEB_MASTER_DIRECT_DELETE",
      targetType: "Opportunity",
      targetId: id,
      details: existing.title,
    });
    return NextResponse.json({ deleted: true, immediate: true });
  }

  try {
    assertValidDeletionTransition(existing.status, "request");
  } catch (err) {
    if (err instanceof InvalidDeletionTransition) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("Unexpected error requesting opportunity deletion:", err);
    logError("api/opportunities/[id] DELETE", err);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }

  const updated = await prisma.opportunity.update({
    where: { id },
    data: buildDeletionUpdate("request", admin.id),
  });
  return NextResponse.json({ requested: true, opportunity: updated });
}
