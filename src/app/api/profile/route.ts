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
  const { fullName, gender, phone, country, education, careerInterests, portfolioUrl, linkedinUrl, githubUrl, completeOnboarding } = body;

  // Never trust a client-supplied timestamp for this — only ever set to the
  // server's own clock, and only in the one direction (completing
  // onboarding), never cleared back to null by a client request.
  const onboardingCompletedAt = completeOnboarding ? new Date() : undefined;

  const profile = await prisma.profile.upsert({
    where: { userId: session.user.id },
    update: { fullName, gender, phone, country, education, careerInterests, portfolioUrl, linkedinUrl, githubUrl, ...(onboardingCompletedAt ? { onboardingCompletedAt } : {}) },
    create: { userId: session.user.id, fullName, gender, phone, country, education, careerInterests, portfolioUrl, linkedinUrl, githubUrl, onboardingCompletedAt },
  });

  return NextResponse.json(profile);
}
