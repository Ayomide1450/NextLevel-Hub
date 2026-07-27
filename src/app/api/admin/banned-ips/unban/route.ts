import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// POST /api/admin/banned-ips/unban — { ip } — Master+ only. Manual escape
// hatch for the fail2ban-style auto-ban in src/lib/ip-ban.ts: a shared
// office/campus/CGNAT IP can trip the threshold on behalf of one bad actor
// and lock out everyone else behind it for the rest of the ban window —
// this must never be a dead end for a legitimate user.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden — Master+ only." }, { status: 403 });

  const { ip } = await request.json();
  if (!ip) return NextResponse.json({ error: "Missing ip." }, { status: 400 });

  await prisma.bannedIp.deleteMany({ where: { ip } });

  logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: "UNBAN_IP",
    targetType: "BannedIp",
    targetId: ip,
    details: `lifted early by ${admin.name}`,
  });

  return NextResponse.json({ unbanned: true });
}
