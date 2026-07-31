import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// POST /api/admin/announcement-requests/[id]/approve — Master+ only. Sends
// the originally-requested announcement to every user now that it's been
// reviewed.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Master+ only." }, { status: 403 });

  const req = await prisma.announcementRequest.findUnique({ where: { id } });
  if (!req || req.status !== "PENDING") {
    return NextResponse.json({ error: "This request is no longer pending." }, { status: 400 });
  }
  // See security-requests/[id]/approve for why this check exists — a
  // promoted-to-Master requester could otherwise approve their own broadcast.
  if (req.requestedById === admin.id) {
    return NextResponse.json({ error: "You can't approve a request you filed yourself." }, { status: 400 });
  }

  // Same TOCTOU concern as campaign approve-send: claim the request
  // atomically via updateMany's WHERE clause before sending anything, so
  // two Masters approving near-simultaneously can't both win.
  const result = await prisma.$transaction(async (tx) => {
    const claim = await tx.announcementRequest.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "APPROVED", reviewedById: admin.id, reviewedByName: admin.name, reviewedAt: new Date() },
    });
    if (claim.count === 0) return null;

    const users = await tx.user.findMany({ select: { id: true } });
    await tx.notification.createMany({
      data: users.map((u) => ({ userId: u.id, type: "ANNOUNCEMENT", message: req.message })),
    });
    return { userCount: users.length };
  });

  if (!result) {
    return NextResponse.json({ error: "This request is no longer pending." }, { status: 400 });
  }

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "APPROVE_ANNOUNCEMENT_REQUEST",
    targetType: "Announcement",
    targetId: id,
    details: `requested by ${req.requestedByName}: "${req.message}" to ${result.userCount} users`,
  });

  return NextResponse.json({ approved: true, sentTo: result.userCount });
}
