import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank } from "@/lib/admin-roles";
import { logAdminAction } from "@/lib/admin-audit";

// POST /api/admin/campaigns/[id]/send — sends a DRAFT/SCHEDULED campaign now,
// for Master+. Fans it out as a Notification per matching user. Fine at
// launch scale; move to a background queue if the user count makes this loop
// too slow. Staff/Manager can't unilaterally trigger this — same
// request/approve pattern as Announcements and the deletion chain — so this
// only moves the campaign to PENDING_APPROVAL for them.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (campaign.status === "SENT") return NextResponse.json({ error: "Already sent." }, { status: 400 });
  if (campaign.status === "PENDING_APPROVAL") {
    return NextResponse.json({ error: "This campaign is already pending Master approval." }, { status: 409 });
  }

  if (!hasAdminRank(admin.role, "MASTER")) {
    await prisma.campaign.update({
      where: { id },
      data: { status: "PENDING_APPROVAL", requestedById: admin.id, requestedByName: admin.name },
    });
    logAdminAction({ adminId: admin.id, adminName: admin.name, action: "REQUEST_CAMPAIGN_SEND", targetType: "Campaign", targetId: id, details: campaign.title });
    return NextResponse.json({ requested: true });
  }

  const users = await prisma.user.findMany({
    where: campaign.audience === "ALL" ? {} : { role: campaign.audience as "USER" | "PREMIUM" },
    select: { id: true },
  });

  await prisma.$transaction([
    prisma.notification.createMany({
      data: users.map((u) => ({ userId: u.id, type: "CAMPAIGN", message: campaign.message })),
    }),
    prisma.campaign.update({ where: { id }, data: { status: "SENT", sentAt: new Date() } }),
  ]);

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "SEND_CAMPAIGN",
    targetType: "Campaign",
    targetId: id,
    details: `"${campaign.title}" to ${users.length} users`,
  });

  return NextResponse.json({ sentTo: users.length });
}
