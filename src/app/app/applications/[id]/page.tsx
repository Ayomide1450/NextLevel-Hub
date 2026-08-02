import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import ApplicationMessageThread from "@/components/ui/ApplicationMessageThread";
import ApplicationTimeline from "@/components/ui/ApplicationTimeline";
import WithdrawApplicationButton from "@/components/ui/WithdrawApplicationButton";
import InterviewResponseButtons from "@/components/ui/InterviewResponseButtons";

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
