import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// POST /api/opportunities/[id]/share — public, fire-and-forget
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await prisma.opportunity.update({ where: { id }, data: { shares: { increment: 1 } } }).catch(() => {});
  return NextResponse.json({ tracked: true });
}
