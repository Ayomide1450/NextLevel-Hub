import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getAccessibleChannel } from "@/lib/channel-access";

// POST /api/admin/channels/[id]/read — replaces the old single-column
// /api/admin/messages/read. Upserts this admin's per-channel read cursor,
// creating the membership row if this is the first time they've opened a
// built-in channel they were never explicitly joined to.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.channelMember.upsert({
    where: { channelId_adminId: { channelId: id, adminId: admin.id } },
    update: { lastReadAt: new Date() },
    create: { channelId: id, adminId: admin.id, adminName: admin.name, lastReadAt: new Date() },
  });

  return NextResponse.json({ ok: true });
}
