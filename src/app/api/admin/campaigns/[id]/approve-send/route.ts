import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// POST /api/admin/campaigns/[id]/approve-send — Master+ only. Actually sends
// a campaign a Staff/Manager requested via the gated /send route.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Master+ only." }, { status: 403 });

  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign || campaign.status !== "PENDING_APPROVAL") {
    return NextResponse.json({ error: "This campaign is no longer pending approval." }, { status: 400 });
  }

  const users = await prisma.user.findMany({
    where: campaign.audience === "ALL" ? {} : { role: campaign.audience as "USER" | "PREMIUM" },
    select: { id: true },
  });

  await prisma.$transaction([
    prisma.notification.createMany({
      data: users.map((u) => ({ userId: u.id, type: "CAMPAIGN", message: campaign.message })),
    }),
    prisma.campaign.update({
      where: { id },
      data: { status: "SENT", sentAt: new Date(), approvedById: admin.id, approvedByName: admin.name },
    }),
  ]);

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "APPROVE_CAMPAIGN_SEND",
    targetType: "Campaign",
    targetId: id,
    details: `requested by ${campaign.requestedByName}: "${campaign.title}" to ${users.length} users`,
  });

  return NextResponse.json({ approved: true, sentTo: users.length });
}
