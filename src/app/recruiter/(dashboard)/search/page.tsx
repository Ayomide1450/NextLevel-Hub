import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getApplicantAccess, manageableOpportunityFilter } from "@/lib/recruiter-applicant-access";
import CandidateSearch from "./CandidateSearch";

export default async function RecruiterSearchPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  // Only listings a candidate could actually be invited to apply for —
  // workspace-wide, matching what api/recruiter/candidates/invite accepts.
  // A narrower picker here would just make that route unreachable for a
  // teammate, which is the kind of mismatch that reads as a broken feature.
  const access = await getApplicantAccess(session.user.id);
  const opportunities = await prisma.opportunity.findMany({
    where: { ...manageableOpportunityFilter(access), status: "PUBLISHED", applicationMethod: "INTERNAL" },
    select: { id: true, title: true },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Search candidates</h2>
      <p className="text-sm text-ink/65 mb-6">
        Find candidates who&apos;ve opted in to recruiter search, before they&apos;ve applied anywhere.
      </p>
      <CandidateSearch opportunities={opportunities} />
    </div>
  );
}
