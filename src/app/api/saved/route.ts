import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";

// GET /api/saved — current user's saved opportunities
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const saved = await prisma.savedOpportunity.findMany({
    where: { userId: session.user.id },
    include: { opportunity: true },
    orderBy: { id: "desc" },
  });
  return NextResponse.json(saved);
}

// POST /api/saved — { opportunityId } — toggles save/unsave
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { opportunityId } = await request.json();
  if (!opportunityId) return NextResponse.json({ error: "opportunityId is required" }, { status: 400 });

  const existing = await prisma.savedOpportunity.findUnique({
    where: { userId_opportunityId: { userId: session.user.id, opportunityId } },
  });

  if (existing) {
    await prisma.savedOpportunity.delete({ where: { id: existing.id } });
    return NextResponse.json({ saved: false });
  }

  await prisma.savedOpportunity.create({ data: { userId: session.user.id, opportunityId } });
  return NextResponse.json({ saved: true });
}
