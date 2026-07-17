import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

// POST /api/admin/live-chat/[id]/close
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const conversation = await prisma.supportConversation.findUnique({ where: { id } });
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (conversation.assignedAdminId !== admin.id) {
    return NextResponse.json({ error: "This conversation is assigned to a different admin." }, { status: 403 });
  }

  await prisma.supportConversation.update({ where: { id }, data: { status: "CLOSED" } });
  return NextResponse.json({ closed: true });
}
