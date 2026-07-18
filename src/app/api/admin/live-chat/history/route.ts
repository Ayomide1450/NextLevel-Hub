import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

// GET /api/admin/live-chat/history — past CLOSED conversations, most recent first.
export async function GET() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const conversations = await prisma.supportConversation.findMany({
    where: { status: "CLOSED" },
    orderBy: { updatedAt: "desc" },
    take: 100,
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });

  return NextResponse.json({ conversations });
}
