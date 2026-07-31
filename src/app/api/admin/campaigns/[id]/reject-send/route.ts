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

  // `send` moves either a DRAFT or a SCHEDULED campaign to PENDING_APPROVAL
  // without recording which one it was. Always reverting to DRAFT here
  // silently drops the schedule intent — scheduledAt itself is never cleared
  // by `send`, so its presence is enough to restore the right prior status.
  await prisma.campaign.update({
    where: { id },
    data: { status: campaign.scheduledAt ? "SCHEDULED" : "DRAFT", requestedById: null, requestedByName: null },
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
