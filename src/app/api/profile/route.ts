import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";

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
