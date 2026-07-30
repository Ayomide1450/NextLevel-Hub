import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";
import { updateOpportunityEmbedding } from "@/lib/vector-search";
import { notifyInstantSubscribers } from "@/lib/notification-engine";
import { invalidateCache, CACHE_KEYS } from "@/lib/cache";
import { sendOpportunityApprovedEmail } from "@/lib/email";

// POST — STAFF+ approves a recruiter-submitted opportunity, publishing it.
// Single-step (not the 3-tier chain) — publishing new content is lower-risk
// than deleting existing content, which is what warrants the fuller chain.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  // Must actually be a pending recruiter submission — without this guard, a
  // STAFF admin could POST here on ANY opportunity id (visible in every
  // admin URL) and force-publish it, including resurrecting one that's
  // DELETED/PENDING_DELETION/RECOMMENDED_DELETION and bypassing the 3-tier
  // deletion approval chain entirely.
  const existing = await prisma.opportunity.findUnique({ where: { id } });
  if (!existing || existing.status !== "PENDING") {
    return NextResponse.json({ error: "This isn't a pending submission awaiting review." }, { status: 400 });
  }

  const updated = await prisma.opportunity.update({ where: { id }, data: { status: "PUBLISHED" } });
  updateOpportunityEmbedding(id).catch(() => {}); // fire-and-forget — search just won't include this one until it completes
  notifyInstantSubscribers(updated).catch((err) => console.error("Instant subscriber notification failed:", err));
  invalidateCache(CACHE_KEYS.FEATURED_OPPORTUNITIES, CACHE_KEYS.TRENDING_OPPORTUNITIES).catch(() => {});

  if (updated.submittedBy) {
    const recruiter = await prisma.user.findUnique({ where: { id: updated.submittedBy }, select: { email: true, name: true } });
    if (recruiter) sendOpportunityApprovedEmail(recruiter.email, recruiter.name || "there", updated.title).catch(() => {});
  }

  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "APPROVE_SUBMISSION", targetType: "Opportunity", targetId: id, details: updated.title });
  return NextResponse.json({ opportunity: updated });
}
