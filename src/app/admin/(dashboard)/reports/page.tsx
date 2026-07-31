import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

export default async function AdminReportsPage() {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) redirect("/admin");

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
      <h1 className="font-display text-2xl text-ink mb-1">Reports</h1>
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
          <div key={label as string} className="bg-muted rounded-2xl p-4">
            <div className="font-mono text-[11px] uppercase text-ink/50">{label}</div>
            <div className="text-2xl font-semibold text-ink mt-1">{value}</div>
          </div>
        ))}
      </div>

      <h2 className="font-mono text-[11px] uppercase tracking-wide text-ink/50 mb-2.5">Applications by status</h2>
      <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <tbody>
          {applicationsByStatus.map((row) => (
            <tr key={row.status} className="border-b border-line/50">
              <td className="py-2">{row.status}</td>
              <td className="text-right">{row._count}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
