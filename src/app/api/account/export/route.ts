import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// GET /api/account/export — returns everything stored about this user as a
// downloadable JSON file. Fulfills the "you may request a copy of your data"
// promise already made in the Privacy Policy.
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [user, profile, applications, savedOpportunities, coverLetters, builtResume] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, role: true, createdAt: true, premiumUntil: true },
    }),
    prisma.profile.findUnique({ where: { userId } }),
    prisma.application.findMany({ where: { userId }, include: { opportunity: { select: { title: true, organization: true } } } }),
    prisma.savedOpportunity.findMany({ where: { userId }, include: { opportunity: { select: { title: true } } } }),
    prisma.coverLetter.findMany({ where: { userId } }).catch(() => []),
    prisma.builtResume.findUnique({ where: { userId } }),
  ]);

  const exportData = {
    exportedAt: new Date().toISOString(),
    account: user,
    profile,
    applications,
    savedOpportunities,
    coverLetters,
    builtResume,
  };

  return new NextResponse(JSON.stringify(exportData, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": "attachment; filename=my-nextlevelhub-data.json",
    },
  });
}
