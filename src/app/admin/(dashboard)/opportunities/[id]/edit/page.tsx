import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import OpportunityForm from "@/components/ui/OpportunityForm";

export default async function AdminEditOpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const opportunity = await prisma.opportunity.findUnique({ where: { id } });
  if (!opportunity) notFound();

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-6">Edit opportunity</h2>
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
        }}
      />
    </div>
  );
}
