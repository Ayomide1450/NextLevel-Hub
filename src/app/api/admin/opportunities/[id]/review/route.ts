import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";
import { updateOpportunityEmbedding } from "@/lib/vector-search";

// POST /api/admin/opportunities/[id]/review — STAFF+. Publish or reject an
// imported opportunity sitting at AI_DRAFT/PENDING. Deliberately separate
// from the general PATCH route (src/app/api/opportunities/[id]/route.ts),
// which intentionally does NOT allow status changes — that route's
// EDITABLE_FIELDS whitelist exists specifically to keep the STAFF ->
// MANAGER -> MASTER deletion-approval chain from being bypassed. Publish/
// reject here is a different, narrower transition (AI_DRAFT/PENDING only)
// and is not part of that chain.
const REVIEWABLE_STATUSES = ["AI_DRAFT", "PENDING"];

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const action = body.action;
  if (action !== "publish" && action !== "reject") {
    return NextResponse.json({ error: "action must be 'publish' or 'reject'." }, { status: 400 });
  }

  const existing = await prisma.opportunity.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!REVIEWABLE_STATUSES.includes(existing.status)) {
    return NextResponse.json({ error: `Only imported opportunities awaiting review can be ${action}ed.` }, { status: 400 });
  }

  if (action === "publish") {
    if (existing.applicationMethod === "EXTERNAL" && !existing.applyUrl) {
      return NextResponse.json({ error: "Add a verified application URL before publishing — the AI could not confidently extract one." }, { status: 400 });
    }
    const updated = await prisma.opportunity.update({ where: { id }, data: { status: "PUBLISHED" } });
    updateOpportunityEmbedding(id).catch(() => {});
    logAdminAction({ adminId: admin.id, adminName: admin.name, action: "PUBLISH_IMPORTED_OPPORTUNITY", targetType: "Opportunity", targetId: id, details: updated.title });
    return NextResponse.json(updated);
  }

  const updated = await prisma.opportunity.update({ where: { id }, data: { status: "REJECTED" } });
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "REJECT_IMPORTED_OPPORTUNITY", targetType: "Opportunity", targetId: id, details: updated.title });
  return NextResponse.json(updated);
}
