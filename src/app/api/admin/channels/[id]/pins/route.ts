import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getAccessibleChannel } from "@/lib/channel-access";

// GET /api/admin/channels/[id]/pins — all currently-pinned messages, for the
// pinned-messages banner/panel.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const pinned = await prisma.channelMessage.findMany({
    where: { channelId: id, pinnedAt: { not: null }, deletedAt: null },
    orderBy: { pinnedAt: "desc" },
  });

  return NextResponse.json({ pinned });
}
