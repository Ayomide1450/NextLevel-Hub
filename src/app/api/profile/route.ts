import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";

// GET /api/profile — used by onboarding to check which fields (country,
// careerInterests) the signup wizard already collected, so it can skip
// asking again instead of duplicating those questions.
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const profile = await prisma.profile.findUnique({ where: { userId: session.user.id } });
  return NextResponse.json(profile);
}

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const { fullName, country, education, careerInterests } = body;

  const profile = await prisma.profile.upsert({
    where: { userId: session.user.id },
    update: { fullName, country, education, careerInterests },
    create: { userId: session.user.id, fullName, country, education, careerInterests },
  });

  return NextResponse.json(profile);
}
