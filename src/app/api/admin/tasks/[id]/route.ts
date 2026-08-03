import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { hasAdminRank, resolveDisplayName } from "@/lib/admin-roles";
import { logAdminAction } from "@/lib/admin-audit";

const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 4000;
const VALID_STATUSES = ["TODO", "IN_PROGRESS", "WAITING_REVIEW", "COMPLETED", "CANCELLED"];

// PATCH /api/admin/tasks/[id] — the assignee (and only the assignee, if not
// MANAGER+) may change ONLY `status`; MANAGER+ may edit any field including
// reassignment.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const task = await prisma.adminTask.findUnique({ where: { id } });
  if (!task) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const isManager = hasAdminRank(admin.role, "MANAGER");
  const isAssignee = task.assignedToId === admin.id;
  if (!isManager && !isAssignee) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const data: Record<string, unknown> = {};

  if (typeof body?.status === "string") {
    if (!VALID_STATUSES.includes(body.status)) return NextResponse.json({ error: "Invalid status." }, { status: 400 });
    data.status = body.status;
  }

  if (!isManager) {
    const attemptedOtherField = ["title", "description", "assignedToId", "dueDate", "channelId"].some((f) => f in (body ?? {}));
    if (attemptedOtherField) {
      return NextResponse.json({ error: "You can only update the status of a task assigned to you." }, { status: 403 });
    }
  } else {
    if (typeof body?.title === "string") {
      const title = body.title.trim();
      if (!title) return NextResponse.json({ error: "Title can't be empty." }, { status: 400 });
      if (title.length > MAX_TITLE_LENGTH) return NextResponse.json({ error: "Title is too long." }, { status: 400 });
      data.title = title;
    }
    if (typeof body?.description === "string") {
      data.description = body.description.trim().slice(0, MAX_DESCRIPTION_LENGTH) || null;
    }
    if ("assignedToId" in (body ?? {})) {
      const assignedToId = typeof body.assignedToId === "string" ? body.assignedToId : null;
      if (assignedToId) {
        const assignee = await prisma.adminUser.findUnique({ where: { id: assignedToId }, select: { name: true, displayName: true } });
        if (!assignee) return NextResponse.json({ error: "Assignee not found." }, { status: 404 });
        data.assignedToId = assignedToId;
        data.assignedToName = resolveDisplayName(assignee);
      } else {
        data.assignedToId = null;
        data.assignedToName = null;
      }
    }
    if ("dueDate" in (body ?? {})) {
      const dueDate = typeof body.dueDate === "string" && body.dueDate ? new Date(body.dueDate) : null;
      if (dueDate && Number.isNaN(dueDate.getTime())) return NextResponse.json({ error: "Invalid due date." }, { status: 400 });
      data.dueDate = dueDate;
    }
  }

  const updated = await prisma.adminTask.update({ where: { id }, data });

  if (isManager && Object.keys(data).some((k) => k !== "status")) {
    await logAdminAction({
      adminId: admin.id,
      adminName: admin.name,
      action: "EDIT_TASK",
      targetType: "AdminTask",
      targetId: id,
      details: `Edited task "${updated.title}"`,
    });
  }

  return NextResponse.json({ task: updated });
}

// DELETE /api/admin/tasks/[id] — MANAGER+ only. Soft-cancels (status →
// CANCELLED) rather than physically deleting, for the same audit-trail
// reasoning as every other soft-delete in this app.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  const task = await prisma.adminTask.findUnique({ where: { id } });
  if (!task) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.adminTask.update({ where: { id }, data: { status: "CANCELLED" } });
  await logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "CANCEL_TASK",
    targetType: "AdminTask",
    targetId: id,
    details: `Cancelled task "${task.title}"`,
  });

  return NextResponse.json({ ok: true });
}
