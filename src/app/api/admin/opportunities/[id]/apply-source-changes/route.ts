import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";
import { updateOpportunityEmbedding } from "@/lib/vector-search";
import type { TrackedChangeField } from "@/lib/opportunity-change-diff";

// POST /api/admin/opportunities/[id]/apply-source-changes — STAFF+. Applies
// every still-pending OpportunityChange row (a re-crawl detected the source
// changed while this opportunity was already PUBLISHED — see
// src/lib/crawl-queue.ts) onto the opportunity's live fields, in one
// explicit admin action. "action": "apply" or "dismiss" — dismiss marks the
// changes reviewed without touching the live fields (the admin decided the
// source's new content isn't actually worth adopting).
const APPLIABLE_FIELDS: TrackedChangeField[] = ["deadline", "eligibility", "benefits", "description", "documentsNeeded", "applyUrl"];

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const action = body.action;
  if (action !== "apply" && action !== "dismiss") {
    return NextResponse.json({ error: "action must be 'apply' or 'dismiss'." }, { status: 400 });
  }

  const pending = await prisma.opportunityChange.findMany({ where: { opportunityId: id, appliedAt: null } });
  if (pending.length === 0) {
    return NextResponse.json({ error: "No pending source changes for this opportunity." }, { status: 400 });
  }

  if (action === "apply") {
    const data: Record<string, unknown> = {};
    for (const change of pending) {
      if (!APPLIABLE_FIELDS.includes(change.field as TrackedChangeField)) continue;
      data[change.field] = change.field === "deadline" ? (change.newValue ? new Date(change.newValue) : null) : change.newValue;
    }
    await prisma.$transaction([
      prisma.opportunity.update({ where: { id }, data: { ...data, hasPendingSourceChanges: false } }),
      prisma.opportunityChange.updateMany({ where: { id: { in: pending.map((c) => c.id) } }, data: { appliedAt: new Date() } }),
    ]);
    updateOpportunityEmbedding(id).catch(() => {});
    logAdminAction({ adminId: admin.id, adminName: admin.name, action: "APPLY_SOURCE_CHANGES", targetType: "Opportunity", targetId: id, details: `${pending.length} field(s)` });
  } else {
    await prisma.$transaction([
      prisma.opportunity.update({ where: { id }, data: { hasPendingSourceChanges: false } }),
      prisma.opportunityChange.updateMany({ where: { id: { in: pending.map((c) => c.id) } }, data: { appliedAt: new Date() } }),
    ]);
    logAdminAction({ adminId: admin.id, adminName: admin.name, action: "DISMISS_SOURCE_CHANGES", targetType: "Opportunity", targetId: id, details: `${pending.length} field(s)` });
  }

  return NextResponse.json({ applied: action === "apply", count: pending.length });
}
