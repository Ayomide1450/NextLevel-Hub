import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

// PATCH /api/admin/users/[id] — { role: "USER" | "PREMIUM" }
// Only touches customer accounts (User model). Admin roles (STAFF/MANAGER/MASTER)
// live entirely on AdminUser now — see /admin/admins for managing those.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { role } = await request.json();
  if (!["USER", "PREMIUM"].includes(role)) {
    return NextResponse.json({ error: "Invalid role" }, { status: 400 });
  }

  const updated = await prisma.user.update({ where: { id }, data: { role } });
  return NextResponse.json({ id: updated.id, role: updated.role });
}
