import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

// GET /api/admin/live-chat — polled by the admin's Live Chat page. Returns
// every WAITING conversation (any Staff+ can claim one) plus this specific
// admin's own ACTIVE ones.
export async function GET() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const conversations = await prisma.supportConversation.findMany({
    where: {
      OR: [{ status: "WAITING" }, { status: "ACTIVE", assignedAdminId: admin.id }],
    },
    orderBy: { updatedAt: "desc" },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });

  return NextResponse.json({ conversations });
}
