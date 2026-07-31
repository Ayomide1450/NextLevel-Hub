import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// POST /api/admin/security-requests/[id]/approve — Master+ only. Actually
// executes the originally-requested action now that it's been reviewed.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Master+ only." }, { status: 403 });

  const req = await prisma.securityActionRequest.findUnique({ where: { id } });
  if (!req || req.status !== "PENDING") {
    return NextResponse.json({ error: "This request is no longer pending." }, { status: 400 });
  }
  // Normally unreachable — Staff/Manager file requests, only Master+ can
  // approve — but a Manager promoted to Master before their own pending
  // request is reviewed could otherwise approve it themselves, defeating
  // the entire point of requiring a second reviewer.
  if (req.requestedById === admin.id) {
    return NextResponse.json({ error: "You can't approve a request you filed yourself." }, { status: 400 });
  }

  const dataByAction: Record<string, object> = {
    suspend: { suspended: true },
    "force-reset": { forcePasswordReset: true },
    "logout-everywhere": { sessionVersion: { increment: 1 } },
  };
  const data = dataByAction[req.action];
  if (!data) return NextResponse.json({ error: "Unrecognized action on this request." }, { status: 400 });

  const updated = await prisma.user.update({ where: { id: req.targetUserId }, data });

  if (req.action === "suspend" && updated.role === "RECRUITER") {
    await prisma.opportunity.updateMany({ where: { submittedBy: req.targetUserId, status: "PUBLISHED" }, data: { status: "PENDING" } });
  }

  await prisma.securityActionRequest.update({
    where: { id },
    data: { status: "APPROVED", reviewedById: admin.id, reviewedByName: admin.name, reviewedAt: new Date() },
  });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: `APPROVE_${req.action.toUpperCase().replace(/-/g, "_")}_REQUEST`,
    targetType: "User",
    targetId: req.targetUserId,
    details: `requested by ${req.requestedByName}: ${updated.email}`,
  });

  return NextResponse.json({ approved: true });
}
