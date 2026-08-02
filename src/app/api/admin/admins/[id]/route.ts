import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";
import { sendAdminRoleChangedEmail } from "@/lib/email";

// PATCH /api/admin/admins/[id] — { role } (MASTER only)
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Master Admin only." }, { status: 403 });

  const target = await prisma.adminUser.findUnique({ where: { id }, select: { role: true, name: true, email: true } });
  if (target?.role === "WEB_MASTER") {
    return NextResponse.json({ error: "Web Master accounts can't be changed through the app — this is intentional." }, { status: 403 });
  }

  const { role } = await request.json();
  // WEB_MASTER is deliberately never assignable here — it can only ever be
  // set directly in the database by the actual site owner, never granted
  // through the app's own admin UI by anyone, including a Master.
  if (!["STAFF", "MANAGER", "MASTER"].includes(role)) {
    return NextResponse.json({ error: "Invalid role" }, { status: 400 });
  }

  const updated = await prisma.adminUser.update({ where: { id }, data: { role } });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "CHANGE_ADMIN_ROLE",
    targetType: "AdminUser",
    targetId: id,
    details: `${updated.email} -> ${role}`,
  });

  // Only notify on a real transition — re-saving the same role (if that ever
  // happens from the client) shouldn't spam an email.
  if (target && target.role !== role) {
    sendAdminRoleChangedEmail(target.email, target.name, target.role, role).catch(() => {});
  }

  return NextResponse.json({ id: updated.id, role: updated.role });
}

// DELETE /api/admin/admins/[id] — remove an admin account (MASTER only)
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Master Admin only." }, { status: 403 });

  if (id === admin.id) {
    return NextResponse.json({ error: "You can't remove your own account while logged in as it." }, { status: 400 });
  }

  const target = await prisma.adminUser.findUnique({ where: { id }, select: { email: true, role: true } });
  if (target?.role === "WEB_MASTER") {
    return NextResponse.json({ error: "Web Master accounts can't be removed through the app — this is intentional." }, { status: 403 });
  }

  await prisma.adminUser.delete({ where: { id } });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "REMOVE_ADMIN",
    targetType: "AdminUser",
    targetId: id,
    details: target?.email,
  });

  return NextResponse.json({ deleted: true });
}
