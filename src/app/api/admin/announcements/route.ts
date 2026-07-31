import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank } from "@/lib/admin-roles";
import { logAdminAction } from "@/lib/admin-audit";

// GET /api/admin/announcements — recent broadcasts, for the admin page's history list
export async function GET() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const recent = await prisma.notification.findMany({
    where: { type: "ANNOUNCEMENT" },
    orderBy: { createdAt: "desc" },
    take: 10,
    distinct: ["message"],
  });
  return NextResponse.json({ recent });
}

// POST /api/admin/announcements — { message } — broadcasts to every user
// immediately for Master+. Staff/Manager can't unilaterally message every
// user, same reasoning as the deletion chain and SecurityActionRequest: this
// only files a request for Master+ review (see AnnouncementRequest).
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { message } = await request.json();
  if (!message?.trim()) return NextResponse.json({ error: "Message is required." }, { status: 400 });

  if (!hasAdminRank(admin.role, "MASTER")) {
    const existingPending = await prisma.announcementRequest.findFirst({
      where: { message, status: "PENDING" },
    });
    if (existingPending) {
      return NextResponse.json({ error: "An identical announcement is already pending review." }, { status: 409 });
    }

    const created = await prisma.announcementRequest.create({
      data: { message, requestedById: admin.id, requestedByName: admin.name },
    });

    logAdminAction({ adminId: admin.id, adminName: admin.name, action: "REQUEST_ANNOUNCEMENT", targetType: "Announcement", targetId: created.id, details: message });

    return NextResponse.json({ requested: true, message: "Sent for Master approval — this hasn't gone out yet." });
  }

  const users = await prisma.user.findMany({ select: { id: true } });
  await prisma.notification.createMany({
    data: users.map((u) => ({ userId: u.id, type: "ANNOUNCEMENT", message })),
  });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "SEND_ANNOUNCEMENT",
    targetType: "Announcement",
    targetId: "broadcast",
    details: `"${message}" to ${users.length} users`,
  });

  return NextResponse.json({ sentTo: users.length });
}
