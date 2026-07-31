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

  const users = await prisma.user.findMany({ select: { id: true } });
  await prisma.notification.createMany({
    data: users.map((u) => ({ userId: u.id, type: "ANNOUNCEMENT", message: req.message })),
  });

  await prisma.announcementRequest.update({
    where: { id },
    data: { status: "APPROVED", reviewedById: admin.id, reviewedByName: admin.name, reviewedAt: new Date() },
  });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "APPROVE_ANNOUNCEMENT_REQUEST",
    targetType: "Announcement",
    targetId: id,
    details: `requested by ${req.requestedByName}: "${req.message}" to ${users.length} users`,
  });

  return NextResponse.json({ approved: true, sentTo: users.length });
}
