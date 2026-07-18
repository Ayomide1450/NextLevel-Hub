import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// GET /api/resume-builder — load the user's saved builder content
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const resume = await prisma.builtResume.findUnique({ where: { userId } });
  return NextResponse.json(resume);
}

// PUT /api/resume-builder — { template, data } — upsert (one resume per user)
export async function PUT(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { template, data } = await request.json();
  if (!data) return NextResponse.json({ error: "data is required" }, { status: 400 });

  const resume = await prisma.builtResume.upsert({
    where: { userId },
    update: { template: template || "classic", data: JSON.stringify(data) },
    create: { userId, template: template || "classic", data: JSON.stringify(data) },
  });

  return NextResponse.json(resume);
}
