import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";

// GET /api/applications — current user's applications
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const applications = await prisma.application.findMany({
    where: { userId: session.user.id },
    include: { opportunity: true },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json(applications);
}

// POST /api/applications — { opportunityId } — start tracking an opportunity
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { opportunityId } = await request.json();
  if (!opportunityId) return NextResponse.json({ error: "opportunityId is required" }, { status: 400 });

  const application = await prisma.application.create({
    data: { userId: session.user.id, opportunityId, status: "INTERESTED" },
  });
  return NextResponse.json(application, { status: 201 });
}
