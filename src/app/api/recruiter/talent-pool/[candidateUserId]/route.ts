import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";

// DELETE /api/recruiter/talent-pool/[candidateUserId] — remove from this
// recruiter's own pool. deleteMany (not delete) so removing an entry that's
// already gone, or was never this recruiter's, is a silent no-op rather
// than a 404/500 — same idempotent-delete reasoning used elsewhere.
export async function DELETE(_request: Request, { params }: { params: Promise<{ candidateUserId: string }> }) {
  const { candidateUserId } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed, retryAfterMs } = await checkRateLimit(`talent-pool-remove:${userId}`, 30, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  await prisma.talentPoolEntry.deleteMany({ where: { recruiterId: userId, candidateUserId } });
  return NextResponse.json({ removed: true });
}
