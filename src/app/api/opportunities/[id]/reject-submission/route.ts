import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// POST — STAFF+ rejects a recruiter-submitted opportunity.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  // Must actually be a pending recruiter submission — without this guard, a
  // STAFF admin could POST here on ANY opportunity id (visible in every
  // admin URL) and instantly pull a live PUBLISHED listing from public view,
  // achieving the same effect as reject-deletion without needing MANAGER
  // rank, bypassing the 3-tier deletion approval chain entirely.
  const existing = await prisma.opportunity.findUnique({ where: { id } });
  if (!existing || existing.status !== "PENDING") {
    return NextResponse.json({ error: "This isn't a pending submission awaiting review." }, { status: 400 });
  }

  const updated = await prisma.opportunity.update({ where: { id }, data: { status: "REJECTED" } });
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "REJECT_SUBMISSION", targetType: "Opportunity", targetId: id, details: updated.title });
  return NextResponse.json({ opportunity: updated });
}
