import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank } from "@/lib/admin-roles";
import { logAdminAction } from "@/lib/admin-audit";

type Action = "suspend" | "unsuspend" | "unlock" | "force-reset" | "logout-everywhere";

// Suspend, force-reset, and logout-everywhere restrict or disrupt real
// access — serious enough that Staff/Manager can only request them, Master+
// must approve. Unlock/unsuspend are restorative (giving access back), so
// those stay immediate for any Staff+ admin — no reason to gate handing
// someone their own access back behind another admin's approval.
const REQUIRES_APPROVAL: Action[] = ["suspend", "force-reset", "logout-everywhere"];

// POST /api/admin/users/[id]/security — { action, reason? } (STAFF+, see above for what needs Master+ approval)
// The rank floor here is deliberately STAFF, matching the REQUIRES_APPROVAL
// comment above — Staff can only ever reach the request-filing branch below
// for suspend/force-reset/logout-everywhere, never the immediate-execution
// path (that still requires MASTER). It was previously gated at MANAGER,
// which silently locked Staff out despite this route's own documented design.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { action, reason }: { action: Action; reason?: string } = await request.json();

  const dataByAction: Record<Action, object> = {
    suspend: { suspended: true },
    unsuspend: { suspended: false },
    unlock: { lockedUntil: null, failedLoginCount: 0 },
    "force-reset": { forcePasswordReset: true },
    "logout-everywhere": { sessionVersion: { increment: 1 } },
  };

  if (!dataByAction[action]) return NextResponse.json({ error: "Invalid action" }, { status: 400 });

  // Staff/Manager hitting a gated action: file a request instead of acting.
  if (REQUIRES_APPROVAL.includes(action) && !hasAdminRank(admin.role, "MASTER")) {
    const existingPending = await prisma.securityActionRequest.findFirst({
      where: { targetUserId: id, action, status: "PENDING" },
    });
    if (existingPending) {
      return NextResponse.json({ error: "A request for this exact action is already pending review." }, { status: 409 });
    }

    const created = await prisma.securityActionRequest.create({
      data: { targetUserId: id, action, reason, requestedById: admin.id, requestedByName: admin.name },
    });

    logAdminAction({
      adminId: admin.id,
      adminName: admin.name,
      action: `REQUEST_${action.toUpperCase().replace(/-/g, "_")}`,
      targetType: "User",
      targetId: id,
      details: created.id,
    });

    return NextResponse.json({ requested: true, message: "Sent for Master approval — this doesn't take effect until then." });
  }

  const updated = await prisma.user.update({ where: { id }, data: dataByAction[action] });

  // Best-practice safety: a suspended recruiter's already-published listings
  // shouldn't just stay live with no accountable owner. Move them back to
  // PENDING so an admin consciously re-reviews each one, rather than either
  // silently leaving them up or silently deleting content that might still
  // be legitimate — the human decides, this just makes sure a human looks.
  if (action === "suspend" && updated.role === "RECRUITER") {
    await prisma.opportunity.updateMany({
      where: { submittedBy: id, status: "PUBLISHED" },
      data: { status: "PENDING" },
    });
  }

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: action.toUpperCase().replace(/-/g, "_") + "_USER",
    targetType: "User",
    targetId: id,
    details: updated.email,
  });

  return NextResponse.json({
    id: updated.id,
    suspended: updated.suspended,
    lockedUntil: updated.lockedUntil,
    forcePasswordReset: updated.forcePasswordReset,
  });
}
