import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { renderSimpleMarkdown } from "@/lib/simple-markdown";
import { FileText, Users, ClipboardList, ListChecks, Gift } from "lucide-react";
import ReportOpportunityButton from "@/components/ui/ReportOpportunityButton";
import { findSimilarOpportunities } from "@/lib/vector-search";
import ShareButton from "@/components/ui/ShareButton";
import { auth } from "@/auth";
import OpportunityActions from "@/components/ui/OpportunityActions";
import { formatSalaryRange } from "@/lib/salary";
import { refCode } from "@/lib/format";
import { categoryLabels } from "@/lib/opportunity-category-labels";

function formatDate(d: Date | null) {
  if (!d) return "No deadline";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default async function OpportunityDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();

  const [opportunity, savedRow, vectorSimilar] = await Promise.all([
    prisma.opportunity.findUnique({ where: { id } }),
    session?.user?.id
      ? prisma.savedOpportunity.findUnique({ where: { userId_opportunityId: { userId: session.user.id, opportunityId: id } } })
      : Promise.resolve(null),
    findSimilarOpportunities(id, 3).catch(() => []),
  ]);

  // Matches the public detail page's guard (src/app/opportunities/[id]/page.tsx)
  // — without it, a soft-deleted/draft/AI-unreviewed opportunity stays fully
  // viewable to any signed-in user who has the id, contradicting the
  // PUBLISHED-only invariant documented on Opportunity.status in schema.prisma.
  if (!opportunity || opportunity.status !== "PUBLISHED") notFound();

  // Real semantic similarity when available; falls back to "closing soon"
  // if this opportunity (or the catalog generally) doesn't have embeddings
  // yet — e.g. before the backfill has run. Never an empty section.
  const similar =
    vectorSimilar.length > 0
      ? await prisma.opportunity.findMany({ where: { id: { in: vectorSimilar.map((s) => s.id) } } })
      : await prisma.opportunity.findMany({
          where: { status: "PUBLISHED", NOT: { id }, OR: [{ deadline: null }, { deadline: { gte: new Date() } }] },
          take: 3,
          orderBy: { deadline: "asc" },
        });

  // Fire-and-forget — never block rendering on this, and never let a
  // failure here affect the page at all.
  prisma.opportunity.update({ where: { id }, data: { views: { increment: 1 } } }).catch(() => {});

  const isClosed = opportunity.deadline ? opportunity.deadline < new Date() : false;

  return (
    <div>
      <Link href="/app/opportunities" className="font-mono text-[13px] text-ink/65 font-semibold mb-6 inline-block">
        ← Back to Opportunities
      </Link>

      <div className="flex flex-col sm:flex-row bg-white border border-line rounded-[20px] overflow-hidden mb-6">
        <div className="flex-1 p-5 sm:p-8">
          <div className="flex flex-wrap justify-between items-center gap-x-3 gap-y-1 font-mono text-[11px] uppercase tracking-[0.1em] text-ink/50 mb-5">
            <span>NextLevel Air · {categoryLabels[opportunity.category] ?? opportunity.category}</span>
            <span className="whitespace-nowrap">Ref: {refCode(opportunity.id)}</span>
          </div>
          <h1 className="font-display text-[24px] sm:text-[28px] md:text-[34px] leading-tight break-words text-ink font-semibold mb-1.5">{opportunity.title}</h1>
          <div className="text-ink/65 text-[14.5px] mb-6 break-words">{opportunity.organization}</div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-5 border-t border-dashed border-line-2">
            {[
              { label: "Gate (Country)", value: opportunity.destinationCountry || (opportunity.remote ? "Remote" : "—") },
              { label: "Class (Funding)", value: formatSalaryRange(opportunity) || opportunity.funding || "—" },
              { label: "Boarding (Deadline)", value: formatDate(opportunity.deadline) },
              { label: "Status", value: isClosed ? "Closed" : "Open" },
            ].map((f) => (
              <div key={f.label}>
                <div className="font-mono text-[10px] uppercase tracking-wide text-ink/50">{f.label}</div>
                <div className="font-mono text-[15px] font-semibold text-ink mt-1">{f.value}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="w-full sm:w-[210px] flex-shrink-0 bg-ink text-white border-t-2 sm:border-t-0 sm:border-l-2 border-dashed border-white/25 p-6 flex flex-col items-center justify-center gap-4">
          <div className="text-center">
            <div className="font-mono text-[11px] uppercase tracking-wide text-white/50">Status</div>
            <div className={`font-mono font-bold text-base mt-1 ${isClosed ? "text-coral" : "text-gold"}`}>
              {isClosed ? "CLOSED" : "BOARDING"}
            </div>
          </div>
          <div className="w-full h-[42px] ticket-perforation" />
          {!isClosed && (
            <OpportunityActions opportunityId={opportunity.id} applyUrl={opportunity.applyUrl} applicationMethod={opportunity.applicationMethod} savedDefault={!!savedRow} />
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-[1.6fr_1fr] gap-6">
        <div className="space-y-7">
          <div>
            <div className="flex items-center gap-2.5 mb-3.5">
              <span className="w-8 h-8 rounded-lg bg-ink/5 flex items-center justify-center flex-shrink-0">
                <FileText size={15} className="text-ink/70" />
              </span>
              <h3 className="text-[15px] font-semibold text-ink">Overview</h3>
            </div>
            <div
              className="text-[14.5px] text-ink/70 leading-[1.85] [&_strong]:text-ink [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_p]:mb-3.5"
              dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(opportunity.description) }}
            />
          </div>

          {(opportunity.eligibility || opportunity.eligibleCountries.length > 0) && (
            <div className="bg-white border border-line rounded-2xl p-6">
              <div className="flex items-center gap-2.5 mb-3.5">
                <span className="w-8 h-8 rounded-lg bg-teal/10 flex items-center justify-center flex-shrink-0">
                  <Users size={15} className="text-teal" />
                </span>
                <h3 className="text-[15px] font-semibold text-ink">Who can apply</h3>
              </div>
              {opportunity.eligibility && (
                <div
                  className="text-[14.5px] text-ink/70 leading-[1.85] [&_strong]:text-ink [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_p]:mb-3.5"
                  dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(opportunity.eligibility) }}
                />
              )}
              {opportunity.eligibleCountries.length > 0 && (
                <div className="mt-3.5 pt-3.5 border-t border-line flex flex-wrap gap-1.5">
                  {opportunity.eligibleCountries.map((c) => (
                    <span key={c} className="text-[12px] font-medium bg-teal/10 text-teal px-2.5 py-1 rounded-full">{c}</span>
                  ))}
                </div>
              )}
            </div>
          )}

          {opportunity.requiredSkills.length > 0 && (
            <div className="bg-white border border-line rounded-2xl p-6">
              <div className="flex items-center gap-2.5 mb-3.5">
                <span className="w-8 h-8 rounded-lg bg-teal/10 flex items-center justify-center flex-shrink-0">
                  <ListChecks size={15} className="text-teal" />
                </span>
                <h3 className="text-[15px] font-semibold text-ink">Required skills</h3>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {opportunity.requiredSkills.map((skill) => (
                  <span key={skill} className="bg-muted text-ink/70 text-xs font-semibold px-2.5 py-1 rounded-full">{skill}</span>
                ))}
              </div>
            </div>
          )}

          {opportunity.documentsNeeded && (
            <div className="bg-white border border-line rounded-2xl p-6">
              <div className="flex items-center gap-2.5 mb-3.5">
                <span className="w-8 h-8 rounded-lg bg-coral/10 flex items-center justify-center flex-shrink-0">
                  <ClipboardList size={15} className="text-coral" />
                </span>
                <h3 className="text-[15px] font-semibold text-ink">Documents you&apos;ll need</h3>
              </div>
              <div
                className="text-[14.5px] text-ink/70 leading-[1.85] [&_strong]:text-ink [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_p]:mb-3.5"
                dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(opportunity.documentsNeeded) }}
              />
            </div>
          )}

          {opportunity.howToApply && (
            <div className="bg-white border border-line rounded-2xl p-6">
              <div className="flex items-center gap-2.5 mb-3.5">
                <span className="w-8 h-8 rounded-lg bg-ink/5 flex items-center justify-center flex-shrink-0">
                  <ListChecks size={15} className="text-ink/70" />
                </span>
                <h3 className="text-[15px] font-semibold text-ink">How to apply</h3>
              </div>
              <div
                className="text-[14.5px] text-ink/70 leading-[1.85] [&_strong]:text-ink [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_p]:mb-3.5"
                dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(opportunity.howToApply) }}
              />
            </div>
          )}

          {opportunity.benefits && (
            <div className="bg-gold/5 border border-gold/20 rounded-2xl p-6">
              <div className="flex items-center gap-2.5 mb-3.5">
                <span className="w-8 h-8 rounded-lg bg-gold/15 flex items-center justify-center flex-shrink-0">
                  <Gift size={15} className="text-gold-deep" />
                </span>
                <h3 className="text-[15px] font-semibold text-ink">What you get</h3>
              </div>
              <div
                className="text-[14.5px] text-ink/70 leading-[1.85] [&_strong]:text-gold-deep [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_p]:mb-3.5"
                dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(opportunity.benefits) }}
              />
            </div>
          )}

          {!isClosed && (
            <div className="pt-2 flex flex-wrap gap-3">
              {opportunity.applicationMethod === "INTERNAL" ? (
                <Link
                  href={`/app/opportunities/${opportunity.id}/apply`}
                  className="inline-flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl hover:-translate-y-0.5 transition-all duration-300"
                >
                  Apply on Platform →
                </Link>
              ) : (
                opportunity.applyUrl && (
                  <a
                    href={opportunity.applyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl hover:-translate-y-0.5 transition-all duration-300"
                  >
                    Visit Official Website →
                  </a>
                )
              )}
              <Link
                href={`/app/cover-letters/new?opportunityId=${opportunity.id}&title=${encodeURIComponent(opportunity.title)}&org=${encodeURIComponent(opportunity.organization)}`}
                className="inline-flex items-center gap-2 border-[1.5px] border-line-2 text-ink font-semibold text-sm px-6 py-3 rounded-xl hover:border-ink transition-all duration-300"
              >
                Generate a cover letter for this
              </Link>
            </div>
          )}
          <div className="pt-3 flex items-center justify-between flex-wrap gap-2">
            <ShareButton opportunityId={opportunity.id} title={opportunity.title} />
            <ReportOpportunityButton opportunityId={opportunity.id} />
          </div>

        </div>

        <div>
          <div className="bg-white border border-line rounded-2xl p-5">
            <h3 className="text-base font-semibold text-ink mb-4">Similar destinations</h3>
            {similar.map((s) => (
              <Link key={s.id} href={`/app/opportunities/${s.id}`} className="flex justify-between items-center py-3 border-b border-line last:border-none">
                <div>
                  <div className="text-[13.5px] font-semibold text-ink">{s.title}</div>
                  <div className="text-[11.5px] text-ink/50">{s.organization}</div>
                </div>
                <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md bg-teal/10 text-teal">{formatDate(s.deadline)}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
