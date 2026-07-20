import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";
import { updateOpportunityEmbedding } from "@/lib/vector-search";

// POST — STAFF+ approves a recruiter-submitted opportunity, publishing it.
// Single-step (not the 3-tier chain) — publishing new content is lower-risk
// than deleting existing content, which is what warrants the fuller chain.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const updated = await prisma.opportunity.update({ where: { id }, data: { status: "PUBLISHED" } });
  updateOpportunityEmbedding(id).catch(() => {}); // fire-and-forget — search just won't include this one until it completes
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "APPROVE_SUBMISSION", targetType: "Opportunity", targetId: id, details: updated.title });
  return NextResponse.json({ opportunity: updated });
}
