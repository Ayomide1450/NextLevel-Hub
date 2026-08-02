import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import TalentPoolList from "./TalentPoolList";

export default async function TalentPoolPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const [entries, opportunities] = await Promise.all([
    prisma.talentPoolEntry.findMany({
      where: { recruiterId: session.user.id },
      orderBy: { createdAt: "desc" },
      include: {
        candidate: {
          select: {
            id: true,
            name: true,
            email: true,
            profile: { select: { skills: true, education: true, country: true, careerInterests: true, discoverableByRecruiters: true } },
          },
        },
      },
    }),
    prisma.opportunity.findMany({
      where: { submittedBy: session.user.id, status: "PUBLISHED", applicationMethod: "INTERNAL" },
      select: { id: true, title: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const candidates = entries.map((e) => ({
    userId: e.candidate.id,
    name: e.candidate.name,
    email: e.candidate.email,
    skills: e.candidate.profile?.skills || [],
    education: e.candidate.profile?.education ?? null,
    country: e.candidate.profile?.country ?? null,
    careerInterests: e.candidate.profile?.careerInterests || [],
    discoverable: e.candidate.profile?.discoverableByRecruiters ?? false,
    note: e.note,
    savedAt: e.createdAt.toISOString(),
  }));

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Talent pool</h2>
      <p className="text-sm text-ink/65 mb-6">
        Candidates you&apos;ve saved for later — from search or wherever else you found them, kept in mind regardless of what you&apos;re hiring for right now.
      </p>
      <TalentPoolList candidates={candidates} opportunities={opportunities} />
    </div>
  );
}
