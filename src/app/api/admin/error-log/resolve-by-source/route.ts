import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// MANAGER, matching the Operations page this action's button lives on.
// Bulk sibling to /api/admin/error-log/[id]/resolve — a source that already
// stopped recurring (the underlying bug got fixed) otherwise sits in the
// list looking exactly as "active" as one still happening right now, since
// nothing here distinguishes "last seen 2 minutes ago" from "last seen 3
// days ago." Clearing a whole source in one action is the fix, rather than
// making an admin click "Mark resolved" once per row.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { source } = await request.json().catch(() => ({}));
  if (!source || typeof source !== "string") {
    return NextResponse.json({ error: "source is required" }, { status: 400 });
  }

  const { count } = await prisma.errorLog.updateMany({
    where: { source, resolved: false },
    data: { resolved: true, resolvedAt: new Date() },
  });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "RESOLVE_ERROR_LOG_BY_SOURCE",
    targetType: "ErrorLog",
    targetId: source,
  });

  return NextResponse.json({ resolved: count });
}
