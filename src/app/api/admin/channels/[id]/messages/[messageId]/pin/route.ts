import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getAccessibleChannel } from "@/lib/channel-access";
import { logAdminAction } from "@/lib/admin-audit";

// POST /api/admin/channels/[id]/messages/[messageId]/pin — MANAGER+ only.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id, messageId } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const message = await prisma.channelMessage.findFirst({ where: { id: messageId, channelId: id, deletedAt: null } });
  if (!message) return NextResponse.json({ error: "Message not found." }, { status: 404 });

  await prisma.channelMessage.update({
    where: { id: messageId },
    data: { pinnedAt: new Date(), pinnedById: admin.id, pinnedByName: admin.name },
  });

  await logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "PIN_MESSAGE",
    targetType: "ChannelMessage",
    targetId: messageId,
    details: `Pinned a message in "${channel.name}"`,
  });

  return NextResponse.json({ ok: true });
}

// DELETE /api/admin/channels/[id]/messages/[messageId]/pin — unpin, MANAGER+ only.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id, messageId } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const message = await prisma.channelMessage.findFirst({ where: { id: messageId, channelId: id } });
  if (!message) return NextResponse.json({ error: "Message not found." }, { status: 404 });

  await prisma.channelMessage.update({
    where: { id: messageId },
    data: { pinnedAt: null, pinnedById: null, pinnedByName: null },
  });

  await logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "UNPIN_MESSAGE",
    targetType: "ChannelMessage",
    targetId: messageId,
    details: `Unpinned a message in "${channel.name}"`,
  });

  return NextResponse.json({ ok: true });
}
