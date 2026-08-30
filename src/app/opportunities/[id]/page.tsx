import { headers } from "next/headers";
import Link from "next/link";
import OpportunityImage from "@/components/ui/OpportunityImage";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { renderSimpleMarkdown, stripMarkdownForPreview } from "@/lib/simple-markdown";
import { buildOpportunityJsonLd } from "@/lib/structured-data";
import { FileText, Users, ClipboardList, ListChecks, Gift } from "lucide-react";
import ReportOpportunityButton from "@/components/ui/ReportOpportunityButton";
import { findSimilarOpportunities } from "@/lib/vector-search";
import ShareButton from "@/components/ui/ShareButton";
import { auth } from "@/auth";
import OpportunityActions from "@/components/ui/OpportunityActions";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { formatSalaryRange } from "@/lib/salary";
import { refCode } from "@/lib/format";
import { categoryLabels } from "@/lib/opportunity-category-labels";
import FadeInSection from "@/components/ui/FadeInSection";
import { Stagger, StaggerItem } from "@/components/ui/Stagger";
import MotionTap from "@/components/ui/MotionTap";

// Genuinely public — no auth redirect, unlike /app/opportunities/[id]. This
// is the page search engines and social-media link previews actually reach;
// the /app version stays as the full interactive experience for logged-in
// users (tracking, saved status, etc.), reached via the same URL pattern
// once someone is signed in.

function formatDate(d: Date | null) {
  if (!d) return "No deadline";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const opportunity = await prisma.opportunity.findUnique({ where: { id } });
  if (!opportunity || opportunity.status !== "PUBLISHED") {
    return { title: "Opportunity not found — NextLevel Hub" };
  }

  const description = stripMarkdownForPreview(opportunity.description).slice(0, 160);
  const title = `${opportunity.title} — ${opportunity.organization} | NextLevel Hub`;
  // Falls back to the site's generated default social card (src/app/opengraph-image.tsx)
  // when this opportunity has no imageUrl of its own — most are admin/recruiter
  // posted and imageUrl is optional, so without an explicit fallback here,
  // pasting one of those links into WhatsApp/social media would show no
  // preview image at all rather than at least the on-brand default.
  const imageUrl = opportunity.imageUrl || "/opengraph-image";

  return {
    title,
    description,
    alternates: { canonical: `/opportunities/${id}` },
    openGraph: {
      title,
      description,
      type: "article",
      images: [{ url: imageUrl }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [imageUrl],
    },
  };
}

export default async function PublicOpportunityDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();

  const [opportunity, savedRow, vectorSimilar] = await Promise.all([
    prisma.opportunity.findUnique({ where: { id } }),
    session?.user?.id
      ? prisma.savedOpportunity.findUnique({ where: { userId_opportunityId: { userId: session.user.id, opportunityId: id } } })
      : Promise.resolve(null),
    findSimilarOpportunities(id, 3).catch(() => []),
  ]);

  if (!opportunity || opportunity.status !== "PUBLISHED") notFound();

  const similar =
    vectorSimilar.length > 0
      ? await prisma.opportunity.findMany({ where: { id: { in: vectorSimilar.map((s) => s.id) } } })
      : await prisma.opportunity.findMany({
          where: { status: "PUBLISHED", NOT: { id }, OR: [{ deadline: null }, { deadline: { gte: new Date() } }] },
          take: 3,
          orderBy: { deadline: "asc" },
        });

  prisma.opportunity.update({ where: { id }, data: { views: { increment: 1 } } }).catch(() => {});

  const isClosed = opportunity.deadline ? opportunity.deadline < new Date() : false;
  const loginRedirect = `/login?callbackUrl=${encodeURIComponent(`/app/opportunities/${opportunity.id}`)}`;
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <div>
      <Navbar />
      <main>
      <script
        type="application/ld+json"
        nonce={nonce}
        // title/organization are admin/recruiter free text, so this can't just be JSON.stringify'd
        // directly into the page — escaping "<" stops a literal "</script>" inside either field from
        // closing this tag early and having the rest interpreted as HTML.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(buildOpportunityJsonLd(opportunity)).replace(/</g, "\\u003c") }}
      />
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-10">
        <Link href="/opportunities" className="font-mono text-[13px] text-ink/65 font-semibold mb-6 inline-block">
          ← Back to Opportunities
        </Link>

        <FadeInSection className="flex flex-col sm:flex-row bg-white border border-line rounded-[20px] overflow-hidden mb-6">
          <div className="flex-1 p-5 sm:p-8">
            <div className="flex flex-wrap justify-between items-center gap-x-3 gap-y-1 font-mono text-[11px] uppercase tracking-[0.1em] text-ink/65 mb-5">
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
                  <div className="font-mono text-[10px] uppercase tracking-wide text-ink/65">{f.label}</div>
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
              session?.user?.id ? (
                <OpportunityActions opportunityId={opportunity.id} applyUrl={opportunity.applyUrl} applicationMethod={opportunity.applicationMethod} savedDefault={!!savedRow} />
              ) : (
                <MotionTap className="w-full">
                  <Link href={loginRedirect} className="w-full text-center bg-gold text-ink font-semibold text-sm px-4 py-2.5 rounded-xl block">
                    Log in to apply
                  </Link>
                </MotionTap>
              )
            )}
          </div>
        </FadeInSection>

        {opportunity.imageUrl && (
          <div className="relative w-full aspect-[16/9] rounded-[20px] overflow-hidden mb-8">
            <OpportunityImage imageUrl={opportunity.imageUrl} title={opportunity.title} sizes="(max-width: 1024px) 100vw, 800px" className="object-cover" priority />
          </div>
        )}

        <div className="grid lg:grid-cols-[1.6fr_1fr] gap-6">
          <Stagger className="space-y-7">
            <StaggerItem>
              <div className="flex items-center gap-2.5 mb-3.5">
                <span className="w-8 h-8 rounded-lg bg-ink/5 flex items-center justify-center flex-shrink-0">
                  <FileText size={15} className="text-ink/70" />
                </span>
                <h2 className="text-[15px] font-semibold text-ink">Overview</h2>
              </div>
              <div
                className="text-[14.5px] text-ink/70 leading-[1.85] [&_strong]:text-ink [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_p]:mb-3.5"
                dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(opportunity.description) }}
              />
            </StaggerItem>

            {(opportunity.eligibility || opportunity.eligibleCountries.length > 0) && (
              <StaggerItem className="bg-white border border-line rounded-2xl p-6">
                <div className="flex items-center gap-2.5 mb-3.5">
                  <span className="w-8 h-8 rounded-lg bg-teal/10 flex items-center justify-center flex-shrink-0">
                    <Users size={15} className="text-teal" />
                  </span>
                  <h2 className="text-[15px] font-semibold text-ink">Who can apply</h2>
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
              </StaggerItem>
            )}

            {opportunity.requiredSkills.length > 0 && (
              <StaggerItem className="bg-white border border-line rounded-2xl p-6">
                <div className="flex items-center gap-2.5 mb-3.5">
                  <span className="w-8 h-8 rounded-lg bg-teal/10 flex items-center justify-center flex-shrink-0">
                    <ListChecks size={15} className="text-teal" />
                  </span>
                  <h2 className="text-[15px] font-semibold text-ink">Required skills</h2>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {opportunity.requiredSkills.map((skill) => (
                    <span key={skill} className="bg-muted text-ink/70 text-xs font-semibold px-2.5 py-1 rounded-full">{skill}</span>
                  ))}
                </div>
              </StaggerItem>
            )}

            {opportunity.documentsNeeded && (
              <StaggerItem className="bg-white border border-line rounded-2xl p-6">
                <div className="flex items-center gap-2.5 mb-3.5">
                  <span className="w-8 h-8 rounded-lg bg-coral/10 flex items-center justify-center flex-shrink-0">
                    <ClipboardList size={15} className="text-coral" />
                  </span>
                  <h2 className="text-[15px] font-semibold text-ink">Documents you&apos;ll need</h2>
                </div>
                <div
                  className="text-[14.5px] text-ink/70 leading-[1.85] [&_strong]:text-ink [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_p]:mb-3.5"
                  dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(opportunity.documentsNeeded) }}
                />
              </StaggerItem>
            )}

            {opportunity.howToApply && (
              <StaggerItem className="bg-white border border-line rounded-2xl p-6">
                <div className="flex items-center gap-2.5 mb-3.5">
                  <span className="w-8 h-8 rounded-lg bg-ink/5 flex items-center justify-center flex-shrink-0">
                    <ListChecks size={15} className="text-ink/70" />
                  </span>
                  <h2 className="text-[15px] font-semibold text-ink">How to apply</h2>
                </div>
                <div
                  className="text-[14.5px] text-ink/70 leading-[1.85] [&_strong]:text-ink [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_p]:mb-3.5"
                  dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(opportunity.howToApply) }}
                />
              </StaggerItem>
            )}

            {opportunity.benefits && (
              <StaggerItem className="bg-gold/5 border border-gold/20 rounded-2xl p-6">
                <div className="flex items-center gap-2.5 mb-3.5">
                  <span className="w-8 h-8 rounded-lg bg-gold/15 flex items-center justify-center flex-shrink-0">
                    <Gift size={15} className="text-gold-deep" />
                  </span>
                  <h2 className="text-[15px] font-semibold text-ink">What you get</h2>
                </div>
                <div
                  className="text-[14.5px] text-ink/70 leading-[1.85] [&_strong]:text-gold-deep [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_p]:mb-3.5"
                  dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(opportunity.benefits) }}
                />
              </StaggerItem>
            )}

            {!isClosed && (
              <StaggerItem className="pt-2 flex flex-wrap gap-3">
                {session?.user?.id ? (
                  opportunity.applicationMethod === "INTERNAL" ? (
                    <MotionTap>
                      <Link
                        href={`/app/opportunities/${opportunity.id}/apply`}
                        className="inline-flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl hover:-translate-y-0.5 transition-all duration-300"
                      >
                        Apply on Platform →
                      </Link>
                    </MotionTap>
                  ) : (
                    opportunity.applyUrl && (
                      <MotionTap>
                        <a
                          href={opportunity.applyUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl hover:-translate-y-0.5 transition-all duration-300"
                        >
                          Visit Official Website →
                        </a>
                      </MotionTap>
                    )
                  )
                ) : (
                  <MotionTap>
                    <Link
                      href={loginRedirect}
                      className="inline-flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl hover:-translate-y-0.5 transition-all duration-300"
                    >
                      Log in to apply →
                    </Link>
                  </MotionTap>
                )}
              </StaggerItem>
            )}
            <StaggerItem className="pt-3 flex items-center justify-between flex-wrap gap-2">
              <ShareButton opportunityId={opportunity.id} title={opportunity.title} />
              <ReportOpportunityButton opportunityId={opportunity.id} />
            </StaggerItem>
          </Stagger>

          <div>
            <FadeInSection className="bg-white border border-line rounded-2xl p-5" delayMs={150}>
              <h2 className="text-base font-semibold text-ink mb-4">Similar destinations</h2>
              <Stagger>
                {similar.map((s) => (
                  <StaggerItem key={s.id}>
                    <Link href={`/opportunities/${s.id}`} className="flex justify-between items-center py-3 border-b border-line last:border-none">
                      <div>
                        <div className="text-[13.5px] font-semibold text-ink">{s.title}</div>
                        <div className="text-[11.5px] text-ink/65">{s.organization}</div>
                      </div>
                      <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md bg-teal/10 text-teal">{formatDate(s.deadline)}</span>
                    </Link>
                  </StaggerItem>
                ))}
              </Stagger>
            </FadeInSection>
          </div>
        </div>
      </div>
      </main>
      <Footer />
    </div>
  );
}
