import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

// GET /api/admin/messages/unread — lightweight poll target for the
// panel-wide ring/badge (AdminShellClient), separate from the full message
// list so the every-few-seconds background poll doesn't pull the whole
// channel history. "Unread" = sent by someone else after this admin's
// lastReadAdminMessageAt cursor (see AdminUser.lastReadAdminMessageAt).
export async function GET() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const self = await prisma.adminUser.findUnique({
    where: { id: admin.id },
    select: { lastReadAdminMessageAt: true },
  });
  const since = self?.lastReadAdminMessageAt ?? new Date(0);

  const [count, latest] = await Promise.all([
    prisma.adminMessage.count({ where: { createdAt: { gt: since }, senderId: { not: admin.id } } }),
    prisma.adminMessage.findFirst({
      where: { senderId: { not: admin.id } },
      orderBy: { createdAt: "desc" },
      select: { senderName: true, content: true, createdAt: true },
    }),
  ]);

  return NextResponse.json({ count, latest });
}
