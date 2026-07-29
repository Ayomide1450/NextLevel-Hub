import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { toCsv, csvResponse } from "@/lib/csv";

// GET /api/admin/user-activity/export — CSV of the customer AuditTrail
// (email changes, password resets, payments, logins, 2FA, account
// deletion, logout-everywhere) for dispute resolution / offline reference.
export async function GET() {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const entries = await prisma.auditTrail.findMany({ orderBy: { createdAt: "desc" }, take: 10000 });

  const csv = toCsv(
    entries.map((e) => ({
      id: e.id,
      createdAt: e.createdAt.toISOString(),
      userId: e.userId,
      userEmail: e.userEmail,
      action: e.action,
      details: e.details ?? "",
      ip: e.ip ?? "",
      userAgent: e.userAgent ?? "",
    })),
    ["id", "createdAt", "userId", "userEmail", "action", "details", "ip", "userAgent"]
  );

  return csvResponse(`user-activity-${new Date().toISOString().slice(0, 10)}.csv`, csv);
}
