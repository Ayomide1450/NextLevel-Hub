import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

const MAX_MESSAGE_LENGTH = 4000;
const PAGE_SIZE = 200; // one shared channel, not per-conversation — cap history returned per poll

// GET /api/admin/messages — the shared admin team-chat channel, polled by
// TeamChatClient. Returns the most recent messages in ascending order.
export async function GET() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const recent = await prisma.adminMessage.findMany({
    orderBy: { createdAt: "desc" },
    take: PAGE_SIZE,
  });

  return NextResponse.json({ messages: recent.reverse() });
}

// POST /api/admin/messages — { content } — post to the shared channel.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { content } = await request.json();
  const trimmed = typeof content === "string" ? content.trim() : "";
  if (!trimmed) return NextResponse.json({ error: "Message can't be empty." }, { status: 400 });
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json({ error: "Message is too long." }, { status: 400 });
  }

  const message = await prisma.adminMessage.create({
    data: { senderId: admin.id, senderName: admin.name, senderRole: admin.role, content: trimmed },
  });

  return NextResponse.json({ message });
}
