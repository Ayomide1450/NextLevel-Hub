import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank } from "@/lib/admin-roles";
import { getAccessibleChannel } from "@/lib/channel-access";
import { logAdminAction } from "@/lib/admin-audit";

const MAX_MESSAGE_LENGTH = 4000;

// PATCH /api/admin/channels/[id]/messages/[messageId] — { content } — edit
// your own message. Nobody, including MANAGER+, can edit someone else's
// message content (moderation is delete-only, not silent rewriting).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id, messageId } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const message = await prisma.channelMessage.findFirst({ where: { id: messageId, channelId: id } });
  if (!message || message.deletedAt) return NextResponse.json({ error: "Message not found." }, { status: 404 });
  if (message.senderId !== admin.id) return NextResponse.json({ error: "You can only edit your own messages." }, { status: 403 });

  const body = await request.json();
  const trimmed = typeof body?.content === "string" ? body.content.trim() : "";
  if (!trimmed) return NextResponse.json({ error: "Message can't be empty." }, { status: 400 });
  if (trimmed.length > MAX_MESSAGE_LENGTH) return NextResponse.json({ error: "Message is too long." }, { status: 400 });

  const updated = await prisma.channelMessage.update({
    where: { id: messageId },
    data: { content: trimmed, editedAt: new Date() },
  });

  return NextResponse.json({ message: updated });
}

// DELETE /api/admin/channels/[id]/messages/[messageId] — soft-delete. Anyone
// can delete their own message; MANAGER+ can delete anyone's (moderation),
// which is the only case that gets audit-logged.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id, messageId } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const message = await prisma.channelMessage.findFirst({ where: { id: messageId, channelId: id } });
  if (!message || message.deletedAt) return NextResponse.json({ error: "Message not found." }, { status: 404 });

  const isOwn = message.senderId === admin.id;
  const isModerator = hasAdminRank(admin.role, "MANAGER");
  if (!isOwn && !isModerator) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await prisma.channelMessage.update({
    where: { id: messageId },
    data: { deletedAt: new Date(), deletedById: admin.id, content: "" },
  });

  if (!isOwn) {
    await logAdminAction({
      adminId: admin.id,
      adminName: admin.name,
      action: "DELETE_CHANNEL_MESSAGE",
      targetType: "ChannelMessage",
      targetId: messageId,
      details: `Deleted a message from ${message.senderName} in "${channel.name}"`,
    });
  }

  return NextResponse.json({ ok: true });
}
