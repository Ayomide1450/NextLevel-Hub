import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getApplicantAccess, manageableOpportunityFilter } from "@/lib/recruiter-applicant-access";
import TalentPoolList from "./TalentPoolList";

export default async function TalentPoolPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const access = await getApplicantAccess(session.user.id);

  const [entries, opportunities] = await Promise.all([
    // The saved list itself stays personal — a talent pool is a recruiter's
    // own shortlist and notes, not workspace state. Only the posting picker
    // below goes workspace-wide, so a saved candidate can be invited to any
    // listing the invite route will actually accept.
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
      where: { ...manageableOpportunityFilter(access), status: "PUBLISHED", applicationMethod: "INTERNAL" },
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
        Candidates you&apos;ve saved for later, kept here regardless of which listing you&apos;re currently hiring for.
      </p>
      <TalentPoolList candidates={candidates} opportunities={opportunities} />
    </div>
  );
}
