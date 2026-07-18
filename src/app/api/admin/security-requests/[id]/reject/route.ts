import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// POST /api/admin/security-requests/[id]/reject — Master+ only
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Master+ only." }, { status: 403 });

  const req = await prisma.securityActionRequest.findUnique({ where: { id } });
  if (!req || req.status !== "PENDING") {
    return NextResponse.json({ error: "This request is no longer pending." }, { status: 400 });
  }

  await prisma.securityActionRequest.update({
    where: { id },
    data: { status: "REJECTED", reviewedById: admin.id, reviewedByName: admin.name, reviewedAt: new Date() },
  });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: `REJECT_${req.action.toUpperCase().replace(/-/g, "_")}_REQUEST`,
    targetType: "User",
    targetId: req.targetUserId,
    details: `requested by ${req.requestedByName}`,
  });

  return NextResponse.json({ rejected: true });
}
