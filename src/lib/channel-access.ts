import { prisma } from "@/lib/prisma";
import { hasAdminRank, resolveDisplayName, type AdminRole } from "@/lib/admin-roles";
import type { Channel } from "@prisma/client";

type Admin = { id: string; role: AdminRole; name: string; displayName?: string | null };

/**
 * Central visibility check for every channel/message/attachment/task route.
 * Built-in channels are gated by rank (Channel.minRank); custom channels and
 * DMs are gated purely by an explicit ChannelMember row, which is what makes
 * "private conversations invisible to unauthorized users" actually true —
 * there is no rank that grants access to a custom/DM channel someone wasn't
 * invited into.
 */
export async function getAccessibleChannel(channelId: string, admin: Admin): Promise<Channel | null> {
  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel) return null;

  if (channel.isCustom || channel.isDm) {
    const member = await prisma.channelMember.findUnique({
      where: { channelId_adminId: { channelId, adminId: admin.id } },
    });
    return member ? channel : null;
  }

  return hasAdminRank(admin.role, channel.minRank ?? "STAFF") ? channel : null;
}

/**
 * Lazily creates a ChannelMember row for built-in channels the admin can see
 * but has never explicitly joined — gives lastReadAt/mutedAt somewhere to
 * live without a backfill step every time a new admin account is created or
 * a new built-in channel is seeded. No-op (upsert) if already a member.
 */
export async function ensureMembership(channelId: string, admin: Admin): Promise<void> {
  await prisma.channelMember.upsert({
    where: { channelId_adminId: { channelId, adminId: admin.id } },
    update: {},
    create: { channelId, adminId: admin.id, adminName: resolveDisplayName(admin) },
  });
}

/** True if `admin` is the channel's creator or otherwise ranked MANAGER+ — the bar for moderation-style actions (archive, force-remove-member, delete-others'-message). */
export function canModerateChannel(channel: Channel, admin: Admin): boolean {
  return admin.id === channel.createdById || hasAdminRank(admin.role, "MANAGER");
}
