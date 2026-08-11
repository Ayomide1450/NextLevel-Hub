import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";

// DELETE /api/recruiter/saved-views/[id]
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed, retryAfterMs } = await checkRateLimit(`saved-view-delete:${userId}`, 30, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const view = await prisma.recruiterSavedView.findUnique({ where: { id } });
  if (!view || view.recruiterId !== userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.recruiterSavedView.delete({ where: { id } });
  return NextResponse.json({ deleted: true });
}
