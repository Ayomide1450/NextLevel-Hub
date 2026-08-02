import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// GET /api/interviews/[id] — full session config + ordered turns. Powers
// resuming the live interview page and rendering the report page (the
// report itself is just the `report` Json column on this same response,
// not a separate endpoint).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const session = await prisma.interviewSession.findUnique({
    where: { id },
    include: {
      turns: { orderBy: { turnIndex: "asc" } },
      // Only ever set for a recruiter-requested screening (see
      // request-screening/route.ts) — lets the frontend show a banner
      // distinguishing a real screening from ordinary self-practice, since
      // otherwise the two look identical to the candidate.
      application: { select: { opportunity: { select: { title: true, organization: true } } } },
    },
  });

  // 404, never 403, on an ownership mismatch — so a guessed id can't be
  // used to confirm a session exists.
  if (!session || session.userId !== userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json(session);
}
