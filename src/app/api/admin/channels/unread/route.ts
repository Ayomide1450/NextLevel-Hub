import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank } from "@/lib/admin-roles";

// GET /api/admin/channels/unread — replaces the old single-scalar
// /api/admin/messages/unread. Panel-wide poll target (AdminShellClient,
// every 5s from every open admin tab) — kept to a FIXED, SMALL number of
// round trips regardless of channel count, not one pair of queries per
// channel. An earlier per-channel-loop version took 6-9s per call once
// there were several channels (each round trip to the DB pool costs real
// time here), which overlapped with the next 5s poll and piled up. Now:
// one query for membership, one for built-ins, one for ALL qualifying
// messages across every relevant channel at once (grouped in JS by
// channel), one for channel metadata. Four queries total, not 2×N.
export async function GET() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const memberships = await prisma.channelMember.findMany({
    where: { adminId: admin.id, mutedAt: null },
    select: { channelId: true, lastReadAt: true },
  });
  const lastReadByChannel = new Map(memberships.map((m) => [m.channelId, m.lastReadAt ?? new Date(0)]));

  const builtIns = await prisma.channel.findMany({
    where: { isCustom: false, isDm: false },
    select: { id: true, name: true, minRank: true },
  });
  for (const c of builtIns) {
    if (!lastReadByChannel.has(c.id) && hasAdminRank(admin.role, c.minRank ?? "STAFF")) {
      lastReadByChannel.set(c.id, new Date(0)); // visible but never joined — everything so far is "unread"
    }
  }

  const channelIds = [...lastReadByChannel.keys()];
  if (channelIds.length === 0) return NextResponse.json({ channels: [], totalUnread: 0 });

  const earliestCursor = new Date(Math.min(...[...lastReadByChannel.values()].map((d) => d.getTime())));

  // One query for every candidate message across every relevant channel —
  // over-fetches slightly for channels with a later cursor (filtered out in
  // JS below) but that's far cheaper than N extra round trips.
  const candidates = await prisma.channelMessage.findMany({
    where: {
      channelId: { in: channelIds },
      createdAt: { gt: earliestCursor },
      senderId: { not: admin.id },
      deletedAt: null,
    },
    orderBy: { createdAt: "desc" },
    select: { channelId: true, senderName: true, content: true, createdAt: true },
  });

  const channelMeta = await prisma.channel.findMany({
    where: { id: { in: channelIds } },
    select: { id: true, name: true, isDm: true },
  });
  const metaById = new Map(channelMeta.map((c) => [c.id, c]));

  const byChannel = new Map<string, { count: number; latest: (typeof candidates)[number] | null }>();
  for (const msg of candidates) {
    const since = lastReadByChannel.get(msg.channelId)!;
    if (msg.createdAt <= since) continue;
    const entry = byChannel.get(msg.channelId) ?? { count: 0, latest: null };
    entry.count += 1;
    if (!entry.latest) entry.latest = msg; // candidates is already createdAt-desc, so the first hit per channel is the latest
    byChannel.set(msg.channelId, entry);
  }

  const channels = [...byChannel.entries()].map(([channelId, { count, latest }]) => {
    const meta = metaById.get(channelId);
    return { channelId, channelName: meta?.name ?? "Channel", isDm: meta?.isDm ?? false, count, latest };
  });
  const totalUnread = channels.reduce((sum, c) => sum + c.count, 0);

  return NextResponse.json({ channels, totalUnread });
}
