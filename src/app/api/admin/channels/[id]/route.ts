import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getAccessibleChannel, canModerateChannel } from "@/lib/channel-access";
import { logAdminAction } from "@/lib/admin-audit";

const MAX_NAME_LENGTH = 80;
const MAX_TOPIC_LENGTH = 200;

// PATCH /api/admin/channels/[id] — { name?, topic? } — rename/re-topic a
// custom channel. Only the channel's OWNER or a MANAGER+ member may edit;
// built-in channels can't be renamed at all (no name/topic fields exposed
// for them in the UI, enforced here too in case of a direct API call).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!channel.isCustom) return NextResponse.json({ error: "Built-in channels can't be renamed." }, { status: 400 });
  if (!canModerateChannel(channel, admin)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const data: { name?: string; topic?: string | null } = {};
  if (typeof body?.name === "string") {
    const name = body.name.trim();
    if (!name) return NextResponse.json({ error: "Channel name can't be empty." }, { status: 400 });
    if (name.length > MAX_NAME_LENGTH) return NextResponse.json({ error: "Channel name is too long." }, { status: 400 });
    data.name = name;
  }
  if (typeof body?.topic === "string") {
    const topic = body.topic.trim();
    if (topic.length > MAX_TOPIC_LENGTH) return NextResponse.json({ error: "Topic is too long." }, { status: 400 });
    data.topic = topic || null;
  }

  const updated = await prisma.channel.update({ where: { id }, data });
  return NextResponse.json({ channel: updated });
}
