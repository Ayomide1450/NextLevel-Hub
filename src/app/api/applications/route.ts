import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// GET /api/applications — current user's applications
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const applications = await prisma.application.findMany({
    where: { userId },
    include: { opportunity: true },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json(applications);
}

// POST /api/applications — { opportunityId } — start tracking an opportunity
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { opportunityId } = await request.json();
  if (!opportunityId) return NextResponse.json({ error: "opportunityId is required" }, { status: 400 });

  const application = await prisma.application.create({
    data: { userId, opportunityId, status: "INTERESTED" },
  });
  return NextResponse.json(application, { status: 201 });
}
