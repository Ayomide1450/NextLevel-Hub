import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getAccessibleChannel, ensureMembership } from "@/lib/channel-access";
import { checkRateLimit } from "@/lib/rate-limit";
import { uploadTeamChatFile, getTeamChatFileSignedUrl, isStorageConfigured } from "@/lib/supabase";
import { checkFileReputation } from "@/lib/virus-scan";
import { FileValidationError } from "@/lib/file-signature";
import { resolveDisplayName } from "@/lib/admin-roles";

const MAX_CONTENT_LENGTH = 4000;

// POST /api/admin/channels/[id]/attachments — multipart { file, content? } —
// uploads a file into the shared "team-chat-files" bucket and creates a
// ChannelMessage carrying it (so it renders inline in the timeline, not as
// a separate disconnected list), in one call.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  if (!isStorageConfigured()) {
    return NextResponse.json(
      { error: "File uploads aren't configured yet — add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env." },
      { status: 503 }
    );
  }

  const { id } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (channel.archivedAt) return NextResponse.json({ error: "This channel is archived." }, { status: 400 });

  const { allowed, retryAfterMs } = await checkRateLimit(`chat-file-upload:${admin.id}`, 20, 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're uploading too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const formData = await request.formData();
  const file = formData.get("file");
  const rawContent = formData.get("content");
  const content = typeof rawContent === "string" ? rawContent.trim().slice(0, MAX_CONTENT_LENGTH) : "";

  if (!(file instanceof File)) return NextResponse.json({ error: "No file provided." }, { status: 400 });

  const buffer = Buffer.from(await file.arrayBuffer());
  const reputation = await checkFileReputation(buffer, file.name);
  if (!reputation.safe) {
    return NextResponse.json({ error: `This file couldn't be accepted: ${reputation.reason}` }, { status: 400 });
  }

  let uploadResult: { path: string; contentType: string };
  try {
    uploadResult = await uploadTeamChatFile(id, file);
  } catch (err) {
    if (err instanceof FileValidationError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("Team chat file upload error:", err);
    return NextResponse.json({ error: "Upload failed. Please try again." }, { status: 400 });
  }

  await ensureMembership(id, admin);

  const message = await prisma.channelMessage.create({
    data: {
      channelId: id,
      senderId: admin.id,
      senderName: resolveDisplayName(admin),
      senderRole: admin.role,
      content,
    },
  });

  const attachment = await prisma.channelAttachment.create({
    data: {
      messageId: message.id,
      channelId: id,
      storagePath: uploadResult.path,
      filename: file.name,
      contentType: uploadResult.contentType,
      sizeBytes: file.size,
      uploadedById: admin.id,
      uploadedByName: resolveDisplayName(admin),
    },
  });

  const signedUrl = await getTeamChatFileSignedUrl(attachment.storagePath);
  return NextResponse.json({ message, attachment: { ...attachment, signedUrl } });
}

// GET /api/admin/channels/[id]/attachments — the channel's "Files" tab.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const channel = await getAccessibleChannel(id, admin);
  if (!channel) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const attachments = await prisma.channelAttachment.findMany({
    where: { channelId: id },
    orderBy: { createdAt: "desc" },
  });

  const withUrls = await Promise.all(
    attachments.map(async (a) => ({ ...a, signedUrl: await getTeamChatFileSignedUrl(a.storagePath) }))
  );

  return NextResponse.json({ attachments: withUrls });
}
