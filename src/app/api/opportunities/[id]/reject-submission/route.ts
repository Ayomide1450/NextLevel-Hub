import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// POST — STAFF+ rejects a recruiter-submitted opportunity.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const updated = await prisma.opportunity.update({ where: { id }, data: { status: "REJECTED" } });
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "REJECT_SUBMISSION", targetType: "Opportunity", targetId: id, details: updated.title });
  return NextResponse.json({ opportunity: updated });
}
