import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import CandidateSearch from "./CandidateSearch";

export default async function RecruiterSearchPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  // Only listings a candidate could actually be invited to apply for.
  const opportunities = await prisma.opportunity.findMany({
    where: { submittedBy: session.user.id, status: "PUBLISHED", applicationMethod: "INTERNAL" },
    select: { id: true, title: true },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Search candidates</h2>
      <p className="text-sm text-ink/65 mb-6">
        Find candidates who&apos;ve opted in to recruiter search — before they&apos;ve applied to anything of yours.
      </p>
      <CandidateSearch opportunities={opportunities} />
    </div>
  );
}
