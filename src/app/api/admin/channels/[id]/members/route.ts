import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank, resolveDisplayName } from "@/lib/admin-roles";
import { getAccessibleChannel } from "@/lib/channel-access";
import { logAdminAction } from "@/lib/admin-audit";

// GET /api/admin/channels/[id]/members — member list for the channel's
// members modal.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const members = await prisma.channelMember.findMany({
    where: { channelId: id },
    orderBy: { joinedAt: "asc" },
    select: { adminId: true, adminName: true, role: true, joinedAt: true },
  });
  return NextResponse.json({ members });
}

// POST /api/admin/channels/[id]/members — { adminId } — invite a Staff+
// admin into a custom channel. Only the OWNER or a MANAGER+ existing member
// can invite (mirrors "Managers... invite Staff into department channels"
// directionality from the original spec).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!channel.isCustom) return NextResponse.json({ error: "Built-in channels don't have invite-based membership." }, { status: 400 });

  const membership = await prisma.channelMember.findUnique({
    where: { channelId_adminId: { channelId: id, adminId: admin.id } },
  });
  const canInvite = membership?.role === "OWNER" || hasAdminRank(admin.role, "MANAGER");
  if (!canInvite) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const targetId = typeof body?.adminId === "string" ? body.adminId : "";
  if (!targetId) return NextResponse.json({ error: "adminId is required." }, { status: 400 });

  const target = await prisma.adminUser.findUnique({ where: { id: targetId }, select: { id: true, name: true, displayName: true } });
  if (!target) return NextResponse.json({ error: "Admin not found." }, { status: 404 });

  await prisma.channelMember.upsert({
    where: { channelId_adminId: { channelId: id, adminId: target.id } },
    update: {},
    create: { channelId: id, adminId: target.id, adminName: resolveDisplayName(target) },
  });

  await logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "ADD_CHANNEL_MEMBER",
    targetType: "Channel",
    targetId: id,
    details: `Added ${resolveDisplayName(target)} to "${channel.name}"`,
  });

  return NextResponse.json({ ok: true });
}
