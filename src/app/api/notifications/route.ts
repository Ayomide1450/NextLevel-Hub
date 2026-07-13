import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";

// GET /api/notifications — the signed-in user's most recent notifications
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const notifications = await prisma.notification.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return NextResponse.json(notifications);
}

// PATCH /api/notifications — marks all of the signed-in user's notifications as read
export async function PATCH() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await prisma.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });

  return NextResponse.json({ message: "Marked as read." });
}
