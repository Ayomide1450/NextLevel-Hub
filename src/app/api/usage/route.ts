import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getUsageStatus } from "@/lib/usage";
import { prisma } from "@/lib/prisma";

// GET /api/usage — the signed-in user's current AI usage against free-plan limits.
// Powers the sidebar's "Free plan" widget — real counts, not hardcoded copy.
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, premiumUntil: true } });
  const isPremium = user?.role === "PREMIUM" || (user?.premiumUntil != null && user.premiumUntil > new Date());
  const [resume, coach, coverLetter, voiceInterview] = await Promise.all([
    getUsageStatus(userId, "RESUME_ANALYSIS"),
    getUsageStatus(userId, "COACH_MESSAGE"),
    getUsageStatus(userId, "COVER_LETTER"),
    getUsageStatus(userId, "VOICE_INTERVIEW"),
  ]);

  return NextResponse.json({ role: user?.role ?? "USER", isPremium, resume, coach, coverLetter, voiceInterview });
}
