import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

type Action = "suspend" | "unsuspend" | "unlock" | "force-reset" | "logout-everywhere";

// POST /api/admin/users/[id]/security — { action } (STAFF+)
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { action }: { action: Action } = await request.json();

  const dataByAction: Record<Action, object> = {
    suspend: { suspended: true },
    unsuspend: { suspended: false },
    unlock: { lockedUntil: null, failedLoginCount: 0 },
    "force-reset": { forcePasswordReset: true },
    // Bumping sessionVersion invalidates every session currently issued for
    // this user — see getVerifiedUserId. Distinct from "force-reset": this
    // kicks them out right now; force-reset only takes effect next login.
    "logout-everywhere": { sessionVersion: { increment: 1 } },
  };

  if (!dataByAction[action]) return NextResponse.json({ error: "Invalid action" }, { status: 400 });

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
