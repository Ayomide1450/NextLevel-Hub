import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// Prompt expiry — a "did you apply?" question about a listing the user
// clicked 3 weeks ago is nagging, not helpful. Matches the 14-day window
// documented on Application.externalApplyClickedAt.
const PROMPT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

// GET /api/applications/pending-apply-confirmations — current user's
// external applications that left the site but never got an answer.
// Backs the next-visit trigger in ApplyConfirmationTrigger; the same list
// is re-checked after tab-refocus. Static segment, so it takes precedence
// over /api/applications/[id].
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const pending = await prisma.application.findMany({
    where: {
      userId,
      externalApplyClickedAt: { gte: new Date(Date.now() - PROMPT_MAX_AGE_MS) },
      status: "INTERESTED",
      withdrawnAt: null,
      opportunity: { deletedAt: null, applicationMethod: "EXTERNAL" },
    },
    select: {
      id: true,
      externalApplyClickedAt: true,
      opportunity: { select: { id: true, title: true, organization: true, applyUrl: true } },
    },
    orderBy: { externalApplyClickedAt: "desc" },
    take: 5,
  });
  return NextResponse.json(pending);
}
