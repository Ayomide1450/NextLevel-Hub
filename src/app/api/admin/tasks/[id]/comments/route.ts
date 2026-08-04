import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank, resolveDisplayName } from "@/lib/admin-roles";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_COMMENT_LENGTH = 2000;

function canAccessTask(task: { assignedToId: string | null; createdById: string }, admin: { id: string; role: string }): boolean {
  return task.assignedToId === admin.id || task.createdById === admin.id || hasAdminRank(admin.role, "MANAGER");
}

// GET /api/admin/tasks/[id]/comments
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const task = await prisma.adminTask.findUnique({ where: { id } });
  if (!task) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canAccessTask(task, admin)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const comments = await prisma.adminTaskComment.findMany({ where: { taskId: id }, orderBy: { createdAt: "asc" } });
  return NextResponse.json({ comments });
}

// POST /api/admin/tasks/[id]/comments — { content }
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const task = await prisma.adminTask.findUnique({ where: { id } });
  if (!task) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canAccessTask(task, admin)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { allowed, retryAfterMs } = await checkRateLimit(`task-comment:${admin.id}`, 30, 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're commenting too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const body = await request.json();
  const content = typeof body?.content === "string" ? body.content.trim() : "";
  if (!content) return NextResponse.json({ error: "Comment can't be empty." }, { status: 400 });
  if (content.length > MAX_COMMENT_LENGTH) return NextResponse.json({ error: "Comment is too long." }, { status: 400 });

  const comment = await prisma.adminTaskComment.create({
    data: { taskId: id, authorId: admin.id, authorName: resolveDisplayName(admin), content },
  });

  return NextResponse.json({ comment });
}
