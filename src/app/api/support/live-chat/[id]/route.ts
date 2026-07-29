import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

// GET /api/support/live-chat/[id] — polled by the user's browser every few
// seconds to check status (still waiting? an admin joined? closed?) and
// fetch any new messages. Deliberately open (no auth) since a person waiting
// for chat may not have an account — the random cuid conversation id is the
// only thing needed to read it, same trust model as a password-reset link.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const conversation = await prisma.supportConversation.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({
    status: conversation.status,
    assignedAdminName: conversation.assignedAdminName,
    messages: conversation.messages,
  });
}

// POST /api/support/live-chat/[id] — { content } — the user sends a message.
// Fully unauthenticated by design (see GET above) — previously unbounded,
// letting anyone spam unlimited SupportMessage rows into any known
// conversation id.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`live-chat-msg:${ip}`, 30, 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Sending too fast — please slow down." }, { status: 429 });

  const { id } = await params;
  const conversation = await prisma.supportConversation.findUnique({ where: { id } });
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (conversation.status === "CLOSED") return NextResponse.json({ error: "This conversation has ended." }, { status: 400 });

  const { content } = await request.json();
  if (!content || typeof content !== "string" || !content.trim()) {
    return NextResponse.json({ error: "Message can't be empty." }, { status: 400 });
  }

  const message = await prisma.supportMessage.create({
    data: { conversationId: id, senderType: "USER", senderName: conversation.userName, content: content.trim() },
  });
  await prisma.supportConversation.update({ where: { id }, data: { updatedAt: new Date() } });

  return NextResponse.json(message);
}
