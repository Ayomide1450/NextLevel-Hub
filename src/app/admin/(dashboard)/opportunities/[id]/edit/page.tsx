import { notFound } from "next/navigation";
import ClientRedirect from "@/components/ClientRedirect";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import OpportunityForm from "@/components/ui/OpportunityForm";
import ImportReviewPanel from "@/components/ui/ImportReviewPanel";

export default async function AdminEditOpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  // Re-verify against the DB, not just middleware's JWT-level check — a
  // stale session for a removed/demoted admin shouldn't retain read access.
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return <ClientRedirect to="/admin" />;

  const { id } = await params;
  const opportunity = await prisma.opportunity.findUnique({
    where: { id },
    include: { rawCrawlResult: { select: { markdown: true } } },
  });
  if (!opportunity) notFound();

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-6">Edit opportunity</h2>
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
          country: opportunity.country || "",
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
          tags: opportunity.tags,
        }}
      />
    </div>
  );
}
