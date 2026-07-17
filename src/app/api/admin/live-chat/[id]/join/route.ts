import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

// POST /api/admin/live-chat/[id]/join — claims a WAITING conversation.
// Whoever clicks first wins — the where clause requires status still
// WAITING at update time, so two admins clicking simultaneously can't both
// claim the same conversation (the second one's update simply matches zero
// rows and gets told someone already claimed it).
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const result = await prisma.supportConversation.updateMany({
    where: { id, status: "WAITING" },
    data: { status: "ACTIVE", assignedAdminId: admin.id, assignedAdminName: admin.name },
  });

  if (result.count === 0) {
    return NextResponse.json({ error: "This conversation was already claimed by another admin." }, { status: 409 });
  }

  return NextResponse.json({ joined: true });
}
