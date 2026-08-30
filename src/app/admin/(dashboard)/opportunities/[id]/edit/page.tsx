import { notFound } from "next/navigation";
import ClientRedirect from "@/components/ClientRedirect";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import OpportunityForm from "@/components/ui/OpportunityForm";
import ImportReviewPanel from "@/components/ui/ImportReviewPanel";
import SourceChangesPanel from "@/components/ui/SourceChangesPanel";

export default async function AdminEditOpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  // Re-verify against the DB, not just middleware's JWT-level check — a
  // stale session for a removed/demoted admin shouldn't retain read access.
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return <ClientRedirect to="/admin" />;

  const { id } = await params;
  const [opportunity, pendingChanges] = await Promise.all([
    prisma.opportunity.findUnique({
      where: { id },
      include: { rawCrawlResult: { select: { markdown: true } } },
    }),
    prisma.opportunityChange.findMany({ where: { opportunityId: id, appliedAt: null }, orderBy: { detectedAt: "asc" } }),
  ]);
  if (!opportunity) notFound();

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-6">Edit opportunity</h2>
      {opportunity.hasPendingSourceChanges && pendingChanges.length > 0 && (
        <SourceChangesPanel opportunityId={opportunity.id} changes={pendingChanges} />
      )}
      {opportunity.sourceUrl && (
        <ImportReviewPanel
          opportunityId={opportunity.id}
          status={opportunity.status}
          sourceName={opportunity.sourceName}
          sourceUrl={opportunity.sourceUrl}
          rawMarkdown={opportunity.rawCrawlResult?.markdown ?? null}
        />
      )}
      <OpportunityForm
        initial={{
          id: opportunity.id,
          title: opportunity.title,
          organization: opportunity.organization,
          description: opportunity.description,
          category: opportunity.category,
          destinationCountry: opportunity.destinationCountry || "",
          remote: opportunity.remote,
          funding: opportunity.funding || "",
          deadline: opportunity.deadline ? opportunity.deadline.toISOString() : "",
          applicationMethod: opportunity.applicationMethod,
          applyUrl: opportunity.applyUrl || "",
          imageUrl: opportunity.imageUrl || "",
          eligibility: opportunity.eligibility || "",
          howToApply: opportunity.howToApply || "",
          documentsNeeded: opportunity.documentsNeeded || "",
          benefits: opportunity.benefits || "",
          salaryMin: opportunity.salaryMin,
          salaryMax: opportunity.salaryMax,
          salaryCurrency: opportunity.salaryCurrency || "",
          salaryPeriod: opportunity.salaryPeriod || "",
          requiredSkills: opportunity.requiredSkills,
          eligibleCountries: opportunity.eligibleCountries,
          tags: opportunity.tags,
        }}
      />
    </div>
  );
}
