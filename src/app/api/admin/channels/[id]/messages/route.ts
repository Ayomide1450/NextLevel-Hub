import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getAccessibleChannel, ensureMembership } from "@/lib/channel-access";
import { checkRateLimit } from "@/lib/rate-limit";
import { hasAdminRank, resolveDisplayName } from "@/lib/admin-roles";

const MAX_MESSAGE_LENGTH = 4000;
const PAGE_SIZE = 200; // matches the cap the single-channel Team Chat used, per-channel now instead of global

// @name mentions are matched against the channel's current member list —
// simple substring match on display name is enough for v1 (no @-mention
// autocomplete-driven id insertion needed to make this work).
async function parseMentions(content: string, channelId: string): Promise<string[]> {
  const members = await prisma.channelMember.findMany({ where: { channelId }, select: { adminId: true, adminName: true } });
  return members.filter((m) => content.toLowerCase().includes(`@${m.adminName.toLowerCase()}`)).map((m) => m.adminId);
}

// GET /api/admin/channels/[id]/messages — full-list poll target (matches
// every other chat feature in this app: full-list GET + client setInterval,
// no realtime infra). Top-level messages only by default; thread replies
// are fetched separately via .../messages/[messageId]/replies so the main
// timeline doesn't have to interleave/nest them client-side.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const recent = await prisma.channelMessage.findMany({
    where: { channelId: id, parentMessageId: null },
    orderBy: { createdAt: "desc" },
    take: PAGE_SIZE,
    include: {
      reactions: true,
      _count: { select: { replies: true } },
      // Raw fields only, no signed URL — resolving one per attachment per
      // poll (every 3s) would mean an extra Supabase round trip for every
      // file in the channel on every tick. The client resolves a signed
      // URL on demand (GET .../attachments/[attachmentId]/signed-url) only
      // when someone actually clicks to open one.
      attachments: { select: { id: true, filename: true, contentType: true, sizeBytes: true } },
    },
  });

  // Read receipts reuse the same ChannelMember.lastReadAt cursor the unread
  // badge is built on — no new model. Only fetched for DMs (small, fixed
  // membership) so regular channels don't pay for a query nobody reads.
  let dmReceipts: { adminId: string; adminName: string; lastReadAt: string | null }[] | undefined;
  if (channel.isDm) {
    const others = await prisma.channelMember.findMany({
      where: { channelId: id, adminId: { not: admin.id } },
      select: { adminId: true, adminName: true, lastReadAt: true },
    });
    dmReceipts = others.map((o) => ({ adminId: o.adminId, adminName: o.adminName, lastReadAt: o.lastReadAt?.toISOString() ?? null }));
  }

  return NextResponse.json({ messages: recent.reverse(), dmReceipts });
}

// POST /api/admin/channels/[id]/messages — { content, parentMessageId? } —
// send a top-level message, or a thread reply when parentMessageId is set
// (no separate "reply" route — a reply is just a message with a parent).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (channel.archivedAt) return NextResponse.json({ error: "This channel is archived." }, { status: 400 });
  // Announcements is read-for-everyone, post-for-Manager+ — same rank gate
  // as the existing Announcement broadcast feature elsewhere in the app.
  if (channel.slug === "announcements" && !hasAdminRank(admin.role, "MANAGER")) {
    return NextResponse.json({ error: "Only Manager+ can post in Announcements." }, { status: 403 });
  }

  const { allowed, retryAfterMs } = await checkRateLimit(`chat-send:${admin.id}`, 30, 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're sending messages too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const body = await request.json();
  const trimmed = typeof body?.content === "string" ? body.content.trim() : "";
  const parentMessageId = typeof body?.parentMessageId === "string" ? body.parentMessageId : null;
  if (!trimmed) return NextResponse.json({ error: "Message can't be empty." }, { status: 400 });
  if (trimmed.length > MAX_MESSAGE_LENGTH) return NextResponse.json({ error: "Message is too long." }, { status: 400 });

  if (parentMessageId) {
    const parent = await prisma.channelMessage.findFirst({ where: { id: parentMessageId, channelId: id } });
    if (!parent) return NextResponse.json({ error: "Original message not found." }, { status: 404 });
  }

  await ensureMembership(id, admin);
  const mentionedAdminIds = await parseMentions(trimmed, id);

  const message = await prisma.channelMessage.create({
    data: {
      channelId: id,
      senderId: admin.id,
      senderName: resolveDisplayName(admin),
      senderRole: admin.role,
      content: trimmed,
      parentMessageId,
      mentionedAdminIds,
    },
  });

  // GET returns messages with `reactions`/`_count.replies` included (a fresh
  // message never has either yet, but the client's optimistic-append relies
  // on every message object having the same shape regardless of whether it
  // came from a poll or a just-sent response).
  return NextResponse.json({ message: { ...message, reactions: [], _count: { replies: 0 } } });
}
