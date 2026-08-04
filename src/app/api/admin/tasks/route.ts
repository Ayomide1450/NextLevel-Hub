import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank, resolveDisplayName } from "@/lib/admin-roles";
import { logAdminAction } from "@/lib/admin-audit";
import { checkRateLimit } from "@/lib/rate-limit";
import type { Prisma } from "@prisma/client";

const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 4000;

// GET /api/admin/tasks?assignedToId=me&channelId=&status= — STAFF sees only
// tasks assigned to or created by them by default; MANAGER+ can see every
// task (optionally still filtered by the same query params).
export async function GET(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const assignedToId = searchParams.get("assignedToId");
  const channelId = searchParams.get("channelId");
  const status = searchParams.get("status");

  const where: Prisma.AdminTaskWhereInput = {};
  if (assignedToId) where.assignedToId = assignedToId === "me" ? admin.id : assignedToId;
  if (channelId) where.channelId = channelId;
  if (status) where.status = status as Prisma.AdminTaskWhereInput["status"];

  if (!hasAdminRank(admin.role, "MANAGER") && !assignedToId) {
    where.OR = [{ assignedToId: admin.id }, { createdById: admin.id }];
  }

  const tasks = await prisma.adminTask.findMany({
    where,
    orderBy: [{ status: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }],
    include: { _count: { select: { comments: true, attachments: true } } },
  });

  return NextResponse.json({ tasks });
}

// POST /api/admin/tasks — { title, description?, assignedToId?, channelId?, sourceMessageId?, dueDate? } — MANAGER+ creates/assigns.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { allowed, retryAfterMs } = await checkRateLimit(`task-create:${admin.id}`, 30, 60 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're creating tasks too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const body = await request.json();
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const description = typeof body?.description === "string" ? body.description.trim().slice(0, MAX_DESCRIPTION_LENGTH) : null;
  const assignedToId = typeof body?.assignedToId === "string" ? body.assignedToId : null;
  const channelId = typeof body?.channelId === "string" ? body.channelId : null;
  const sourceMessageId = typeof body?.sourceMessageId === "string" ? body.sourceMessageId : null;
  const dueDate = typeof body?.dueDate === "string" && body.dueDate ? new Date(body.dueDate) : null;

  if (!title) return NextResponse.json({ error: "Title can't be empty." }, { status: 400 });
  if (title.length > MAX_TITLE_LENGTH) return NextResponse.json({ error: "Title is too long." }, { status: 400 });
  if (dueDate && Number.isNaN(dueDate.getTime())) return NextResponse.json({ error: "Invalid due date." }, { status: 400 });

  let assignedToName: string | null = null;
  if (assignedToId) {
    const assignee = await prisma.adminUser.findUnique({ where: { id: assignedToId }, select: { name: true, displayName: true } });
    if (!assignee) return NextResponse.json({ error: "Assignee not found." }, { status: 404 });
    assignedToName = resolveDisplayName(assignee);
  }

  const task = await prisma.adminTask.create({
    data: {
      title,
      description,
      assignedToId,
      assignedToName,
      createdById: admin.id,
      createdByName: resolveDisplayName(admin),
      channelId,
      sourceMessageId,
      dueDate,
    },
  });

  await logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "CREATE_TASK",
    targetType: "AdminTask",
    targetId: task.id,
    details: `Created task "${title}"${assignedToName ? ` assigned to ${assignedToName}` : ""}`,
  });

  return NextResponse.json({ task });
}
