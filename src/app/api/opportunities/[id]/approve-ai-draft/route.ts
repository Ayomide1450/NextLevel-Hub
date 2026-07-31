import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { logAdminAction } from "@/lib/admin-audit";

// POST — STAFF+ approves an AI-drafted opportunity after reviewing/correcting it.
// Refuses to approve if the placeholder applyUrl is still in place — the one
// concrete guard against a reviewer clicking through without actually checking.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const existing = await prisma.opportunity.findUnique({ where: { id } });
  if (!existing || existing.status !== "AI_DRAFT") {
    return NextResponse.json({ error: "This isn't an AI draft awaiting review." }, { status: 400 });
  }
  if (!existing.applyUrl || existing.applyUrl.includes("REPLACE-ME-verify-this-url")) {
    return NextResponse.json(
      { error: "The apply URL is still the AI placeholder — edit and confirm a real URL before approving." },
      { status: 400 }
    );
  }

  const updated = await prisma.opportunity.update({ where: { id }, data: { status: "PUBLISHED" } });
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "APPROVE_AI_DRAFT", targetType: "Opportunity", targetId: id, details: updated.title });
  return NextResponse.json({ opportunity: updated });
}
