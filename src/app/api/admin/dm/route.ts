import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { resolveDisplayName } from "@/lib/admin-roles";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_GROUP_SIZE = 10; // sane cap — the spec doesn't restrict group DM size, but unbounded growth isn't a real use case for an internal admin team

// GET /api/admin/dm — lists the caller's DM channels (1:1 and group),
// separate from GET /api/admin/channels so the UI can render "Direct
// Messages" as its own sidebar section.
export async function GET() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const memberships = await prisma.channelMember.findMany({
    where: { adminId: admin.id, channel: { isDm: true } },
    select: { channelId: true, lastReadAt: true },
  });

  if (memberships.length === 0) return NextResponse.json({ dms: [] });

  // Kept to a fixed, small number of round trips regardless of how many
  // DMs this admin has — same "fetch once, group in JS" reasoning as
  // GET /api/admin/channels (a per-DM loop of 4 queries each took several
  // seconds per call once there were a handful of DMs, and piled up under
  // the 10s poll from TeamChatShell).
  const channelIds = memberships.map((m) => m.channelId);
  const lastReadByChannel = new Map(memberships.map((m) => [m.channelId, m.lastReadAt ?? new Date(0)]));

  const channels = await prisma.channel.findMany({ where: { id: { in: channelIds } } });
  const channelById = new Map(channels.map((c) => [c.id, c]));

  const allMembers = await prisma.channelMember.findMany({
    where: { channelId: { in: channelIds } },
    select: { channelId: true, adminId: true, adminName: true },
  });
  const otherMembersByChannel = new Map<string, { adminId: string; adminName: string }[]>();
  for (const m of allMembers) {
    if (m.adminId === admin.id) continue;
    const list = otherMembersByChannel.get(m.channelId) ?? [];
    list.push({ adminId: m.adminId, adminName: m.adminName });
    otherMembersByChannel.set(m.channelId, list);
  }

  const latestPerChannel = await prisma.channelMessage.findMany({
    where: { channelId: { in: channelIds }, deletedAt: null },
    orderBy: { createdAt: "desc" },
    distinct: ["channelId"],
    select: { channelId: true, senderName: true, content: true, createdAt: true },
  });
  const latestByChannel = new Map(latestPerChannel.map((m) => [m.channelId, m]));

  const earliestCursor = new Date(Math.min(...channelIds.map((id) => lastReadByChannel.get(id)!.getTime())));
  const unreadCandidates = await prisma.channelMessage.findMany({
    where: { channelId: { in: channelIds }, createdAt: { gt: earliestCursor }, senderId: { not: admin.id }, deletedAt: null },
    select: { channelId: true, createdAt: true },
  });
  const unreadCountByChannel = new Map<string, number>();
  for (const msg of unreadCandidates) {
    if (msg.createdAt <= lastReadByChannel.get(msg.channelId)!) continue;
    unreadCountByChannel.set(msg.channelId, (unreadCountByChannel.get(msg.channelId) ?? 0) + 1);
  }

  const dms = channelIds.map((channelId) => {
    const otherMembers = otherMembersByChannel.get(channelId) ?? [];
    return {
      id: channelId,
      name: channelById.get(channelId)?.name || otherMembers.map((m) => m.adminName).join(", "),
      participants: otherMembers,
      unreadCount: unreadCountByChannel.get(channelId) ?? 0,
      latest: latestByChannel.get(channelId) ?? null,
    };
  });

  dms.sort((a, b) => (b.latest?.createdAt?.getTime() ?? 0) - (a.latest?.createdAt?.getTime() ?? 0));
  return NextResponse.json({ dms });
}

// POST /api/admin/dm — { memberAdminIds: string[] } — find-or-create a DM
// channel for exactly that participant set (including the caller). Re-
// messaging the same person/group reuses the existing thread instead of
// creating duplicates.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { allowed, retryAfterMs } = await checkRateLimit(`dm-create:${admin.id}`, 20, 60 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're starting DMs too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const body = await request.json();
  const rawIds: unknown[] = Array.isArray(body?.memberAdminIds) ? body.memberAdminIds : [];
  const otherIds: string[] = [...new Set(rawIds.filter((rid): rid is string => typeof rid === "string" && rid !== admin.id))];
  if (otherIds.length === 0) return NextResponse.json({ error: "Pick at least one other admin." }, { status: 400 });
  if (otherIds.length + 1 > MAX_GROUP_SIZE) return NextResponse.json({ error: `Group DMs are capped at ${MAX_GROUP_SIZE} people.` }, { status: 400 });

  const participants = await prisma.adminUser.findMany({
    where: { id: { in: otherIds } },
    select: { id: true, name: true, displayName: true },
  });
  if (participants.length !== otherIds.length) {
    return NextResponse.json({ error: "One or more admins weren't found." }, { status: 404 });
  }

  const participantIdSet = [admin.id, ...otherIds].sort();

  // Find-or-create: look for an existing DM whose exact member set matches.
  const candidateChannels = await prisma.channel.findMany({
    where: { isDm: true, members: { some: { adminId: admin.id } } },
    include: { members: { select: { adminId: true } } },
  });
  const existing = candidateChannels.find((c) => {
    const ids = c.members.map((m) => m.adminId).sort();
    return ids.length === participantIdSet.length && ids.every((id, i) => id === participantIdSet[i]);
  });
  if (existing) return NextResponse.json({ channel: { id: existing.id } });

  const channel = await prisma.channel.create({
    data: {
      name: participants.map((p) => resolveDisplayName(p)).join(", "),
      isDm: true,
      createdById: admin.id,
      createdByName: resolveDisplayName(admin),
      members: {
        create: [
          { adminId: admin.id, adminName: resolveDisplayName(admin) },
          ...participants.map((p) => ({ adminId: p.id, adminName: resolveDisplayName(p) })),
        ],
      },
    },
  });

  return NextResponse.json({ channel: { id: channel.id } });
}
