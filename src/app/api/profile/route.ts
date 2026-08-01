import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { updateCandidateEmbedding } from "@/lib/candidate-search";

// GET /api/profile — used by onboarding to check which fields (country,
// careerInterests) the signup wizard already collected, so it can skip
// asking again instead of duplicating those questions.
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const profile = await prisma.profile.findUnique({ where: { userId } });
  return NextResponse.json(profile);
}

export async function PATCH(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const { fullName, gender, phone, country, education, careerInterests, portfolioUrl, linkedinUrl, discoverableByRecruiters, completeOnboarding } = body;

  // Never trust a client-supplied timestamp for this — only ever set to the
  // server's own clock, and only in the one direction (completing
  // onboarding), never cleared back to null by a client request.
  const onboardingCompletedAt = completeOnboarding ? new Date() : undefined;

  const profile = await prisma.profile.upsert({
    where: { userId },
    update: { fullName, gender, phone, country, education, careerInterests, portfolioUrl, linkedinUrl, discoverableByRecruiters, ...(onboardingCompletedAt ? { onboardingCompletedAt } : {}) },
    create: { userId, fullName, gender, phone, country, education, careerInterests, portfolioUrl, linkedinUrl, discoverableByRecruiters, onboardingCompletedAt },
  });

  // Fire-and-forget — recruiter search relevance shouldn't block this save.
  // Cheap no-op if there's nothing to embed yet (no skills/education/
  // interests) or GEMINI_API_KEY isn't configured.
  if (education !== undefined || careerInterests !== undefined || discoverableByRecruiters) {
    updateCandidateEmbedding(userId).catch(() => {});
  }

  return NextResponse.json(profile);
}
