import ClientRedirect from "@/components/ClientRedirect";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import ReportRow from "./ReportRow";

export default async function OpportunityReportsPage() {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return <ClientRedirect to="/admin" />;

  const reports = await prisma.opportunityReport.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
  });

  const opportunityIds = reports.map((r) => r.opportunityId);
  const opportunities = await prisma.opportunity.findMany({
    where: { id: { in: opportunityIds } },
    select: { id: true, title: true, organization: true, submittedBy: true },
  });
  const oppMap = new Map(opportunities.map((o) => [o.id, o]));

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Reported listings</h2>
      <p className="text-sm text-ink/65 mb-6">Flagged by candidates as suspicious — review and take action.</p>

      {reports.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">Nothing reported right now.</div>
      )}

      <div className="space-y-3">
        {reports.map((r) => {
          const opp = oppMap.get(r.opportunityId);
          return (
            <ReportRow
              key={r.id}
              id={r.id}
              opportunityId={r.opportunityId}
              opportunityTitle={opp?.title || "Listing removed"}
              organization={opp?.organization || ""}
              hasRecruiter={Boolean(opp?.submittedBy)}
              reason={r.reason}
              details={r.details}
              reporterName={r.reporterName}
              createdAt={r.createdAt.toISOString()}
            />
          );
        })}
      </div>
    </div>
  );
}
