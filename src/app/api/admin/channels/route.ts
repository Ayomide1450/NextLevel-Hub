import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank, resolveDisplayName } from "@/lib/admin-roles";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_NAME_LENGTH = 80;
const MAX_TOPIC_LENGTH = 200;

// GET /api/admin/channels — the channel browser list (built-in channels
// visible at the caller's rank, plus custom channels they're a member of).
// DMs are deliberately excluded here — they live under GET /api/admin/dm so
// the UI can render "Channels" and "Direct Messages" as separate sections
// without filtering one combined list client-side.
export async function GET() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const memberships = await prisma.channelMember.findMany({
    where: { adminId: admin.id },
    select: { channelId: true, lastReadAt: true },
  });
  const memberChannelIds = memberships.map((m) => m.channelId);
  const lastReadByChannel = new Map(memberships.map((m) => [m.channelId, m.lastReadAt]));

  const channels = await prisma.channel.findMany({
    where: {
      isDm: false,
      OR: [{ isCustom: false }, { id: { in: memberChannelIds } }],
    },
    orderBy: { createdAt: "asc" },
  });

  const visible = channels.filter(
    (c) => !c.isCustom ? hasAdminRank(admin.role, c.minRank ?? "STAFF") : memberChannelIds.includes(c.id)
  );

  // Kept to a fixed, small number of round trips regardless of channel
  // count — an earlier per-channel-loop version (3 queries × N channels)
  // took several seconds per call once there were a handful of channels,
  // each round trip costing real time against this DB, and piled up under
  // the 10s poll from TeamChatShell. Same "fetch once, group in JS"
  // technique as GET /api/admin/channels/unread.
  const visibleIds = visible.map((c) => c.id);
  const memberCounts = visibleIds.length
    ? await prisma.channelMember.groupBy({ by: ["channelId"], where: { channelId: { in: visibleIds } }, _count: { _all: true } })
    : [];
  const memberCountById = new Map(memberCounts.map((m) => [m.channelId, m._count._all]));

  const latestPerChannel = visibleIds.length
    ? await prisma.channelMessage.findMany({
        where: { channelId: { in: visibleIds }, deletedAt: null },
        orderBy: { createdAt: "desc" },
        distinct: ["channelId"],
        select: { channelId: true, createdAt: true },
      })
    : [];
  const lastMessageAtById = new Map(latestPerChannel.map((m) => [m.channelId, m.createdAt]));

  const earliestCursor = visibleIds.length
    ? new Date(Math.min(...visibleIds.map((id) => (lastReadByChannel.get(id) ?? new Date(0)).getTime())))
    : new Date(0);
  const unreadCandidates = visibleIds.length
    ? await prisma.channelMessage.findMany({
        where: { channelId: { in: visibleIds }, createdAt: { gt: earliestCursor }, senderId: { not: admin.id }, deletedAt: null },
        select: { channelId: true, createdAt: true },
      })
    : [];
  const unreadCountById = new Map<string, number>();
  for (const msg of unreadCandidates) {
    const since = lastReadByChannel.get(msg.channelId) ?? new Date(0);
    if (msg.createdAt <= since) continue; // over-fetched relative to this specific channel's own (later) cursor
    unreadCountById.set(msg.channelId, (unreadCountById.get(msg.channelId) ?? 0) + 1);
  }

  const result = visible.map((c) => ({
    id: c.id,
    slug: c.slug,
    name: c.name,
    topic: c.topic,
    isCustom: c.isCustom,
    minRank: c.minRank,
    archivedAt: c.archivedAt,
    memberCount: memberCountById.get(c.id) ?? 0,
    unreadCount: unreadCountById.get(c.id) ?? 0,
    lastMessageAt: lastMessageAtById.get(c.id) ?? c.createdAt,
  }));

  return NextResponse.json({ channels: result });
}

// POST /api/admin/channels — { name, topic?, memberAdminIds? } — MANAGER+
// creates a custom channel with explicit invite-only membership. Creator is
// auto-added as OWNER; invited members are added as MEMBER.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { allowed, retryAfterMs } = await checkRateLimit(`channel-create:${admin.id}`, 10, 60 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're creating channels too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const body = await request.json();
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const topic = typeof body?.topic === "string" ? body.topic.trim() : null;
  const memberAdminIds: string[] = Array.isArray(body?.memberAdminIds)
    ? body.memberAdminIds.filter((id: unknown) => typeof id === "string" && id !== admin.id)
    : [];

  if (!name) return NextResponse.json({ error: "Channel name can't be empty." }, { status: 400 });
  if (name.length > MAX_NAME_LENGTH) return NextResponse.json({ error: "Channel name is too long." }, { status: 400 });
  if (topic && topic.length > MAX_TOPIC_LENGTH) return NextResponse.json({ error: "Topic is too long." }, { status: 400 });

  const invitees = memberAdminIds.length
    ? await prisma.adminUser.findMany({ where: { id: { in: memberAdminIds } }, select: { id: true, name: true, displayName: true } })
    : [];

  const channel = await prisma.channel.create({
    data: {
      name,
      topic,
      isCustom: true,
      createdById: admin.id,
      createdByName: resolveDisplayName(admin),
      members: {
        create: [
          { adminId: admin.id, adminName: resolveDisplayName(admin), role: "OWNER" },
          ...invitees.map((i) => ({ adminId: i.id, adminName: resolveDisplayName(i), role: "MEMBER" })),
        ],
      },
    },
  });

  return NextResponse.json({ channel });
}
