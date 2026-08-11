import ClientRedirect from "@/components/ClientRedirect";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import StatCard from "@/components/ui/StatCard";
import { titleCase } from "@/lib/format-enum";

export default async function AdminReportsPage() {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return <ClientRedirect to="/admin" />;

  // Sequential, not Promise.all: 9 concurrent queries on every load of this
  // page was the same connection-pool-exhaustion pattern already fixed
  // elsewhere in the admin panel.
  const userCount = await prisma.user.count();
  const premiumCount = await prisma.user.count({ where: { OR: [{ role: "PREMIUM" }, { premiumUntil: { gt: new Date() } }] } });
  const opportunityCount = await prisma.opportunity.count({ where: { status: "PUBLISHED" } });
  const savedCount = await prisma.savedOpportunity.count();
  const applicationsByStatus = await prisma.application.groupBy({ by: ["status"], _count: true });
  const resumeCount = await prisma.resume.count();
  const coverLetterCount = await prisma.coverLetter.count();
  const coachMessageCount = await prisma.aiChat.count({ where: { role: "user" } });
  const revenue = await prisma.payment.aggregate({ where: { status: "SUCCESS" }, _sum: { amountKobo: true }, _count: true });

  const revenueNaira = ((revenue._sum.amountKobo ?? 0) / 100).toLocaleString();

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Reports</h2>
      <p className="text-sm text-ink/65 mb-6">Snapshot as of now — live data, not cached.</p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {[
          ["Total revenue", `₦${revenueNaira}`],
          ["Successful payments", revenue._count],
          ["Users", userCount],
          ["Premium users", premiumCount],
          ["Published opportunities", opportunityCount],
          ["Saved opportunities", savedCount],
          ["Resumes analyzed", resumeCount],
          ["Cover letters generated", coverLetterCount],
          ["Coach messages sent", coachMessageCount],
        ].map(([label, value]) => (
          <StatCard key={label as string} label={label as string} value={String(value)} />
        ))}
      </div>

      <h2 className="font-mono text-[11px] uppercase tracking-wide text-ink/50 mb-2.5">Applications by status</h2>
      <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <tbody>
          {applicationsByStatus.map((row) => (
            <tr key={row.status} className="border-b border-line/50">
              <td className="py-2">{titleCase(row.status)}</td>
              <td className="text-right">{row._count}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
