import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getAccessibleChannel } from "@/lib/channel-access";
import { getTeamChatFileSignedUrl } from "@/lib/supabase";

// GET /api/admin/channels/[id]/attachments/[attachmentId]/signed-url — fresh
// on-demand signed URL, for a tab left open past the 1h expiry of the URL
// already returned by the attachments list.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; attachmentId: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id, attachmentId } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const attachment = await prisma.channelAttachment.findFirst({ where: { id: attachmentId, channelId: id } });
  if (!attachment) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const signedUrl = await getTeamChatFileSignedUrl(attachment.storagePath);
  return NextResponse.json({ signedUrl });
}
