import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank } from "@/lib/admin-roles";
import { getAccessibleChannel } from "@/lib/channel-access";
import { logAdminAction } from "@/lib/admin-audit";

// DELETE /api/admin/channels/[id]/members/[adminId] — remove a member from
// a custom channel/DM, or leave it yourself. Self-removal always allowed;
// removing someone else requires OWNER or MANAGER+.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; adminId: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id, adminId: targetId } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!channel.isCustom && !channel.isDm) {
    return NextResponse.json({ error: "Built-in channels don't have removable membership." }, { status: 400 });
  }

  const isSelf = targetId === admin.id;
  if (!isSelf) {
    const membership = await prisma.channelMember.findUnique({
      where: { channelId_adminId: { channelId: id, adminId: admin.id } },
    });
    const canRemove = membership?.role === "OWNER" || hasAdminRank(admin.role, "MANAGER");
    if (!canRemove) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await prisma.channelMember.deleteMany({ where: { channelId: id, adminId: targetId } });

  if (!isSelf) {
    await logAdminAction({
      adminId: admin.id,
      adminName: admin.name,
      action: "REMOVE_CHANNEL_MEMBER",
      targetType: "Channel",
      targetId: id,
      details: `Removed admin ${targetId} from "${channel.name}"`,
    });
  }

  return NextResponse.json({ ok: true });
}
