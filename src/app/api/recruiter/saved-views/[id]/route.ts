import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// DELETE /api/recruiter/saved-views/[id]
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const view = await prisma.recruiterSavedView.findUnique({ where: { id } });
  if (!view || view.recruiterId !== userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.recruiterSavedView.delete({ where: { id } });
  return NextResponse.json({ deleted: true });
}
