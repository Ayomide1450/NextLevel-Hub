import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

const VALID_STATUSES = ["OPEN", "PENDING", "RESOLVED", "ARCHIVED"];

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { status } = await request.json();
  if (!VALID_STATUSES.includes(status)) return NextResponse.json({ error: "Invalid status" }, { status: 400 });

  await prisma.contactMessage.update({ where: { id }, data: { status, assignedTo: admin.name } });
  return NextResponse.json({ updated: true });
}
