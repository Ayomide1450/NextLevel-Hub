import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank, resolveDisplayName } from "@/lib/admin-roles";
import { uploadTeamChatFile, getTeamChatFileSignedUrl, isStorageConfigured } from "@/lib/supabase";
import { checkFileReputation } from "@/lib/virus-scan";
import { FileValidationError } from "@/lib/file-signature";
import { checkRateLimit } from "@/lib/rate-limit";

function canAccessTask(task: { assignedToId: string | null; createdById: string }, admin: { id: string; role: string }): boolean {
  return task.assignedToId === admin.id || task.createdById === admin.id || hasAdminRank(admin.role, "MANAGER");
}

// POST /api/admin/tasks/[id]/attachments — reuses the same
// team-chat-files upload pipeline as channel messages (ChannelAttachment is
// shared by both), just parameterized by taskId instead of messageId. A
// standalone task (no originating channel) still needs a storage-path
// scope, so it uses a synthetic `task-<id>` value — ChannelAttachment's
// channelId column is a plain string, not a hard FK to Channel, exactly to
// allow this.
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
  const task = await prisma.adminTask.findUnique({ where: { id } });
  if (!task) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canAccessTask(task, admin)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { allowed, retryAfterMs } = await checkRateLimit(`chat-file-upload:${admin.id}`, 20, 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're uploading too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file provided." }, { status: 400 });

  const buffer = Buffer.from(await file.arrayBuffer());
  const reputation = await checkFileReputation(buffer, file.name);
  if (!reputation.safe) {
    return NextResponse.json({ error: `This file couldn't be accepted: ${reputation.reason}` }, { status: 400 });
  }

  const pathScope = task.channelId ?? `task-${task.id}`;
  let uploadResult: { path: string; contentType: string };
  try {
    uploadResult = await uploadTeamChatFile(pathScope, file);
  } catch (err) {
    if (err instanceof FileValidationError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("Task attachment upload error:", err);
    return NextResponse.json({ error: "Upload failed. Please try again." }, { status: 400 });
  }

  const attachment = await prisma.channelAttachment.create({
    data: {
      taskId: id,
      channelId: pathScope,
      storagePath: uploadResult.path,
      filename: file.name,
      contentType: uploadResult.contentType,
      sizeBytes: file.size,
      uploadedById: admin.id,
      uploadedByName: resolveDisplayName(admin),
    },
  });

  const signedUrl = await getTeamChatFileSignedUrl(attachment.storagePath);
  return NextResponse.json({ attachment: { ...attachment, signedUrl } });
}

// GET /api/admin/tasks/[id]/attachments
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const task = await prisma.adminTask.findUnique({ where: { id } });
  if (!task) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canAccessTask(task, admin)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const attachments = await prisma.channelAttachment.findMany({ where: { taskId: id }, orderBy: { createdAt: "desc" } });
  const withUrls = await Promise.all(attachments.map(async (a) => ({ ...a, signedUrl: await getTeamChatFileSignedUrl(a.storagePath) })));
  return NextResponse.json({ attachments: withUrls });
}
