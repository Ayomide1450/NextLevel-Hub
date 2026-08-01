import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// MANAGER, matching the Operations page this action's button lives on
// (System Health was merged into it) — was previously STAFF, which let any
// Staff-rank admin resolve/hide error rows directly via this route even
// though they can't view /admin/ops at all.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await prisma.errorLog.update({ where: { id }, data: { resolved: true, resolvedAt: new Date() } });
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "RESOLVE_ERROR_LOG", targetType: "ErrorLog", targetId: id });
  return NextResponse.json({ resolved: true });
}
