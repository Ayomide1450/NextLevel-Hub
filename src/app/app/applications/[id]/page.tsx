import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import ApplicationMessageThread from "@/components/ui/ApplicationMessageThread";
import ApplicationTimeline from "@/components/ui/ApplicationTimeline";
import WithdrawApplicationButton from "@/components/ui/WithdrawApplicationButton";
import InterviewResponseButtons from "@/components/ui/InterviewResponseButtons";
import OfferResponseButtons from "@/components/ui/OfferResponseButtons";
import DocumentRequestsList from "@/components/ui/DocumentRequestsList";
import { formatSalaryRange } from "@/lib/salary";

const TERMINAL_STATUSES = ["ACCEPTED", "REJECTED"];

function formatDate(d: Date | null) {
  if (!d) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default async function ApplicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) return null;

  const application = await prisma.application.findUnique({
    where: { id },
    include: { opportunity: true },
  });

  if (!application || application.userId !== session.user.id) notFound();

  const offer = await prisma.offer.findFirst({ where: { applicationId: id }, orderBy: { createdAt: "desc" } });
  const offerSalaryLabel = offer ? formatSalaryRange({ salaryMin: offer.amount, salaryMax: offer.amount, salaryCurrency: offer.currency, salaryPeriod: offer.period }) : null;

  return (
    <div>
      <Link href="/app/applications" className="font-mono text-[13px] text-ink/65 font-semibold mb-6 inline-block">
        ← Back to Applications
      </Link>

      <div className="flex justify-between items-start mb-2">
        <div>
          <h1 className="font-display text-[26px] text-ink font-semibold">{application.opportunity.title}</h1>
          <p className="text-ink/65 text-sm mt-1">{application.opportunity.organization}</p>
        </div>
        {application.withdrawnAt ? (
          <span className="font-mono text-xs font-semibold px-3 py-1.5 rounded-md bg-muted text-ink/50">Withdrawn</span>
        ) : (
          <span className="font-mono text-xs font-semibold px-3 py-1.5 rounded-md bg-gold/15 text-gold-deep">
            {application.status.charAt(0) + application.status.slice(1).toLowerCase()}
          </span>
        )}
      </div>

      {!application.withdrawnAt && !TERMINAL_STATUSES.includes(application.status) && (
        <div className="mb-6">
          <WithdrawApplicationButton applicationId={application.id} />
        </div>
      )}

      <div className="grid lg:grid-cols-[1.6fr_1fr] gap-6">
        <div className="bg-white border border-line rounded-2xl p-5">
          <h3 className="text-base font-semibold text-ink mb-3">Notes</h3>
          <p className="text-sm text-ink/65">{application.notes || "No notes yet."}</p>
        </div>

        {application.opportunity.applicationMethod === "INTERNAL" && (
          <div className="bg-white border border-line rounded-2xl p-5 mt-6 lg:mt-0 lg:col-start-1">
            <h3 className="text-base font-semibold text-ink mb-3">Messages with the recruiter</h3>
            <ApplicationMessageThread applicationId={application.id} myRole="CANDIDATE" />
          </div>
        )}

        {application.opportunity.applicationMethod === "INTERNAL" && (
          <div className="bg-white border border-line rounded-2xl p-5 mt-6 lg:col-start-1">
            <h3 className="text-base font-semibold text-ink mb-3">Requested documents</h3>
            <DocumentRequestsList applicationId={application.id} viewerRole="CANDIDATE" />
          </div>
        )}

        <div className="space-y-4">
          {application.interviewRound > 0 && (
            <div className="bg-ink text-white rounded-2xl p-5">
              <div className="font-mono text-[11px] uppercase text-white/50 mb-1">Interview — Round {application.interviewRound}</div>
              {application.interviewScheduledAt ? (
                <>
                  <div className="text-sm mb-3">{application.interviewScheduledAt.toLocaleString()}</div>
                  {application.interviewConfirmedAt ? (
                    <>
                      <div className="text-[11px] text-teal-light font-semibold mb-3">✓ Confirmed</div>
                      <Link href={`/interview/${application.id}`} className="inline-block bg-gold text-ink font-semibold text-sm px-4 py-2 rounded-lg">
                        Join interview room →
                      </Link>
                    </>
                  ) : (
                    <InterviewResponseButtons applicationId={application.id} />
                  )}
                </>
              ) : (
                <p className="text-sm text-white/60">Waiting for the recruiter to propose a new time.</p>
              )}
            </div>
          )}

          {offer && (
            <div className="bg-gold/5 border border-gold/25 rounded-2xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-semibold text-ink">Offer</h3>
                <span className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded-md ${offer.status === "ACCEPTED" ? "bg-teal/10 text-teal" : offer.status === "DECLINED" ? "bg-muted text-ink/40" : "bg-gold/15 text-gold-deep"}`}>
                  {offer.status}
                </span>
              </div>
              <div className="space-y-2 text-sm mb-4">
                {offerSalaryLabel && <div><span className="text-ink/50">Compensation: </span><span className="font-medium text-ink">{offerSalaryLabel}</span></div>}
                {offer.startDate && <div><span className="text-ink/50">Start date: </span><span className="font-medium text-ink">{formatDate(offer.startDate)}</span></div>}
                {offer.terms && <p className="text-ink/70 text-xs whitespace-pre-line">{offer.terms}</p>}
              </div>
              {offer.status === "PENDING" && <OfferResponseButtons applicationId={application.id} />}
              <Link href={`/app/offers/${application.id}/letter`} className="inline-block text-xs font-semibold text-teal hover:underline mt-3">
                View offer letter →
              </Link>
            </div>
          )}

          <div className="bg-white border border-line rounded-2xl p-5 h-fit">
            <h3 className="text-base font-semibold text-ink mb-4">Details</h3>
            <div className="space-y-3.5 text-sm">
              <div><div className="text-ink/50 text-xs font-mono uppercase">Deadline</div><div className="font-medium text-ink mt-0.5">{formatDate(application.opportunity.deadline)}</div></div>
              <div><div className="text-ink/50 text-xs font-mono uppercase">Last updated</div><div className="font-medium text-ink mt-0.5">{formatDate(application.updatedAt)}</div></div>
              {application.viewedAt && (
                <div><div className="text-ink/50 text-xs font-mono uppercase">Viewed by recruiter</div><div className="font-medium text-teal mt-0.5">{formatDate(application.viewedAt)}</div></div>
              )}
              {application.opportunity.applyUrl && (
                <div><div className="text-ink/50 text-xs font-mono uppercase">Official link</div><a href={application.opportunity.applyUrl} target="_blank" className="font-medium text-teal mt-0.5 block truncate">{application.opportunity.applyUrl}</a></div>
              )}
            </div>
          </div>

          <div className="bg-white border border-line rounded-2xl p-5 h-fit">
            <h3 className="text-base font-semibold text-ink mb-4">Activity</h3>
            <ApplicationTimeline applicationId={application.id} />
          </div>
        </div>
      </div>
    </div>
  );
}
