import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// POST /api/admin/campaigns/[id]/reject-send — Master+ only. Reverts a
// pending send request back to DRAFT so the requester can revise and
// resubmit, rather than leaving it permanently stuck in PENDING_APPROVAL.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Master+ only." }, { status: 403 });

  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign || campaign.status !== "PENDING_APPROVAL") {
    return NextResponse.json({ error: "This campaign is no longer pending approval." }, { status: 400 });
  }

  await prisma.campaign.update({
    where: { id },
    data: { status: "DRAFT", requestedById: null, requestedByName: null },
  });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "REJECT_CAMPAIGN_SEND",
    targetType: "Campaign",
    targetId: id,
    details: `requested by ${campaign.requestedByName}: "${campaign.title}"`,
  });

  return NextResponse.json({ rejected: true });
}
