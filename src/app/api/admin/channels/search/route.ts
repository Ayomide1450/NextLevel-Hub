import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank } from "@/lib/admin-roles";
import { getAccessibleChannel } from "@/lib/channel-access";

const RESULT_LIMIT = 50;

// GET /api/admin/channels/search?q=...&channelId=... — plain
// case-insensitive `contains` search over message content (same convention
// used by other search routes in this app — no pgvector/tsvector needed at
// this scale), scoped to only the channels the caller can actually see so
// private-channel content never leaks through search.
export async function GET(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim() ?? "";
  const channelId = searchParams.get("channelId");
  if (!q) return NextResponse.json({ results: [] });

  let channelIds: string[];
  if (channelId) {
    const channel = await getAccessibleChannel(channelId, admin);
    if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });
    channelIds = [channelId];
  } else {
    const memberships = await prisma.channelMember.findMany({ where: { adminId: admin.id }, select: { channelId: true } });
    const memberChannelIds = memberships.map((m) => m.channelId);
    const builtIns = await prisma.channel.findMany({ where: { isCustom: false, isDm: false }, select: { id: true, minRank: true } });
    const visibleBuiltIns = builtIns.filter((c) => hasAdminRank(admin.role, c.minRank ?? "STAFF")).map((c) => c.id);
    channelIds = [...new Set([...memberChannelIds, ...visibleBuiltIns])];
  }

  const results = await prisma.channelMessage.findMany({
    where: {
      channelId: { in: channelIds },
      deletedAt: null,
      content: { contains: q, mode: "insensitive" },
    },
    orderBy: { createdAt: "desc" },
    take: RESULT_LIMIT,
    include: { channel: { select: { id: true, name: true, isDm: true } } },
  });

  return NextResponse.json({ results });
}
