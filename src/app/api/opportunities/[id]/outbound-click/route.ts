import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// POST /api/opportunities/[id]/outbound-click — public, fire-and-forget.
// Tracks EXTERNAL opportunities' actual "Visit Official Website" clicks,
// distinct from page views — this is the real engagement signal for a
// listing whose application happens elsewhere.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await prisma.opportunity.update({ where: { id }, data: { outboundClicks: { increment: 1 } } }).catch(() => {});
  return NextResponse.json({ tracked: true });
}
