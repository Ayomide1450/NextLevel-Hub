import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getAccessibleChannel } from "@/lib/channel-access";

// GET /api/admin/channels/[id]/messages/[messageId]/replies — full list of
// replies to one message, ascending, for the thread side-panel. Sending a
// reply reuses POST .../messages with parentMessageId set — no separate
// write route needed.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id, messageId } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const parent = await prisma.channelMessage.findFirst({ where: { id: messageId, channelId: id } });
  if (!parent) return NextResponse.json({ error: "Message not found." }, { status: 404 });

  const replies = await prisma.channelMessage.findMany({
    where: { parentMessageId: messageId },
    orderBy: { createdAt: "asc" },
    include: { reactions: true },
  });

  return NextResponse.json({ parent, replies });
}
