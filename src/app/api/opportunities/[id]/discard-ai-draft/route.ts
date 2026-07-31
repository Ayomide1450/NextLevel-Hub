import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// POST — STAFF+ discards an AI draft outright (never published, safe to hard-delete).
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const existing = await prisma.opportunity.findUnique({ where: { id }, select: { status: true, title: true } });
  if (!existing || existing.status !== "AI_DRAFT") {
    return NextResponse.json({ error: "This isn't an AI draft." }, { status: 400 });
  }

  await prisma.opportunity.delete({ where: { id } });
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "DISCARD_AI_DRAFT", targetType: "Opportunity", targetId: id, details: existing.title });
  return NextResponse.json({ discarded: true });
}
