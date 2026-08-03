import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getAccessibleChannel, canModerateChannel } from "@/lib/channel-access";
import { logAdminAction } from "@/lib/admin-audit";

// POST /api/admin/channels/[id]/archive — soft-archives a custom channel
// (never hard-deleted, matching this app's convention elsewhere e.g.
// Opportunity.deletedAt). Archived channels stop accepting new messages but
// stay visible in an "Archived" filter for history.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!channel.isCustom) return NextResponse.json({ error: "Built-in channels can't be archived." }, { status: 400 });
  if (!canModerateChannel(channel, admin)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (channel.archivedAt) return NextResponse.json({ error: "Channel is already archived." }, { status: 400 });

  await prisma.channel.update({ where: { id }, data: { archivedAt: new Date() } });
  await logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "ARCHIVE_CHANNEL",
    targetType: "Channel",
    targetId: id,
    details: `Archived channel "${channel.name}"`,
  });

  return NextResponse.json({ ok: true });
}
