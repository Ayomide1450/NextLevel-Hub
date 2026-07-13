import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

// GET /api/admin/announcements — recent broadcasts, for the admin page's history list
export async function GET() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const recent = await prisma.notification.findMany({
    where: { type: "ANNOUNCEMENT" },
    orderBy: { createdAt: "desc" },
    take: 10,
    distinct: ["message"],
  });
  return NextResponse.json({ recent });
}

// POST /api/admin/announcements — { message } — broadcasts to every user immediately.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { message } = await request.json();
  if (!message?.trim()) return NextResponse.json({ error: "Message is required." }, { status: 400 });

  const users = await prisma.user.findMany({ select: { id: true } });
  await prisma.notification.createMany({
    data: users.map((u) => ({ userId: u.id, type: "ANNOUNCEMENT", message })),
  });

  return NextResponse.json({ sentTo: users.length });
}
