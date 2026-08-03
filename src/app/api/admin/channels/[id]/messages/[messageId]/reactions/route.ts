import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getAccessibleChannel } from "@/lib/channel-access";

const MAX_EMOJI_LENGTH = 8; // a single emoji grapheme is usually 1-4 UTF-16 code units; generous headroom without allowing arbitrary text

// POST /api/admin/channels/[id]/messages/[messageId]/reactions — { emoji } —
// idempotent toggle: reacting with the same emoji you already used removes
// it, otherwise it's added. One route instead of separate add/remove
// endpoints, since the unique (messageId, adminId, emoji) constraint makes
// "does this already exist" a single lookup either way.
export async function POST(request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id, messageId } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const message = await prisma.channelMessage.findFirst({ where: { id: messageId, channelId: id, deletedAt: null } });
  if (!message) return NextResponse.json({ error: "Message not found." }, { status: 404 });

  const body = await request.json();
  const emoji = typeof body?.emoji === "string" ? body.emoji.trim() : "";
  if (!emoji || emoji.length > MAX_EMOJI_LENGTH) {
    return NextResponse.json({ error: "Invalid reaction." }, { status: 400 });
  }

  const existing = await prisma.channelMessageReaction.findUnique({
    where: { messageId_adminId_emoji: { messageId, adminId: admin.id, emoji } },
  });

  if (existing) {
    await prisma.channelMessageReaction.delete({ where: { id: existing.id } });
    return NextResponse.json({ removed: true });
  }

  const reaction = await prisma.channelMessageReaction.create({
    data: { messageId, adminId: admin.id, adminName: admin.name, emoji },
  });
  return NextResponse.json({ reaction });
}
