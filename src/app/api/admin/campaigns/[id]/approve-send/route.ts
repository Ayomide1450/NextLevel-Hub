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
  // See security-requests/[id]/approve for why this check exists — a
  // promoted-to-Master requester could otherwise approve their own send.
  if (campaign.requestedById === admin.id) {
    return NextResponse.json({ error: "You can't approve a send you requested yourself." }, { status: 400 });
  }

  // Two Masters clicking Approve within a moment of each other could both
  // pass the check above before either commits, double-sending the same
  // campaign. Re-check status atomically inside the transaction via
  // updateMany's WHERE clause — only one concurrent request can actually
  // claim it, since Postgres serializes the conditional update itself.
  const result = await prisma.$transaction(async (tx) => {
    const claim = await tx.campaign.updateMany({
      where: { id, status: "PENDING_APPROVAL" },
      data: { status: "SENT", sentAt: new Date(), approvedById: admin.id, approvedByName: admin.name },
    });
    if (claim.count === 0) return null;

    const users = await tx.user.findMany({
      where: campaign.audience === "ALL" ? {} : { role: campaign.audience as "USER" | "PREMIUM" },
      select: { id: true },
    });
    await tx.notification.createMany({
      data: users.map((u) => ({ userId: u.id, type: "CAMPAIGN", message: campaign.message })),
    });
    return { userCount: users.length };
  });

  if (!result) {
    return NextResponse.json({ error: "This campaign is no longer pending approval." }, { status: 400 });
  }

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "APPROVE_CAMPAIGN_SEND",
    targetType: "Campaign",
    targetId: id,
    details: `requested by ${campaign.requestedByName}: "${campaign.title}" to ${result.userCount} users`,
  });

  return NextResponse.json({ approved: true, sentTo: result.userCount });
}
