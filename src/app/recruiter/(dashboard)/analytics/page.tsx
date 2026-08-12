import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { headers } from "next/headers";
import { buildFunnel, averageTimeToHireDays } from "@/lib/hiring-metrics";
import StatCard from "@/components/ui/StatCard";
import { opportunityStatusLabel } from "@/lib/opportunity-status-labels";

export default async function RecruiterAnalyticsPage() {
  const session = await auth();
  // Funnel bar widths are data-driven — rendered as a nonce'd <style> tag
  // instead of a style="" attribute, same pattern as ApplicantRow's
  // ScreeningReportCard (see that file's comment for the full reasoning).
  // A Server Component can read the nonce straight off headers() rather
  // than going through NonceProvider, which exists only for Client
  // Components that can't call headers() themselves.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const [listings, applications] = session?.user?.id
    ? await Promise.all([
        prisma.opportunity.findMany({
          where: { submittedBy: session.user.id },
          orderBy: { views: "desc" },
          include: { _count: { select: { applications: true } } },
        }),
        // Funnel/time-to-hire span every listing this recruiter owns, not
        // just INTERNAL ones — a candidate can still be manually tracked
        // through the pipeline even on an EXTERNAL listing.
        prisma.application.findMany({
          where: { opportunity: { submittedBy: session.user.id } },
          select: { status: true, createdAt: true, acceptedAt: true },
        }),
      ])
    : [[], []];

  const totalViews = listings.reduce((sum, l) => sum + l.views, 0);
  const totalApplicants = listings.reduce((sum, l) => sum + l._count.applications, 0);
  const overallConversion = totalViews > 0 ? Math.round((totalApplicants / totalViews) * 1000) / 10 : 0;

  const funnel = buildFunnel(applications);
  const funnelMax = Math.max(1, ...funnel.map((f) => f.count));
  const timeToHire = averageTimeToHireDays(applications);

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Analytics</h2>
      <p className="text-sm text-ink/65 mb-6">Views and applicant conversion across your listings.</p>

      <div className="grid sm:grid-cols-4 gap-4 mb-8">
        <StatCard label="Total views" value={String(totalViews)} />
        <StatCard label="Total applicants" value={String(totalApplicants)} />
        <StatCard label="Conversion rate" value={`${overallConversion}%`} />
        <StatCard label="Avg. time to hire" value={timeToHire != null ? `${timeToHire}d` : "—"} />
      </div>

      <h3 className="text-sm font-semibold text-ink mb-3">Pipeline funnel</h3>
      <div className="bg-white border border-line rounded-2xl p-5 mb-8">
        {totalApplicants === 0 ? (
          <p className="text-sm text-ink/40">No applicants yet.</p>
        ) : (
          <div className="space-y-2.5">
            {funnel.map((stage) => (
              <div key={stage.key} className="flex items-center gap-3">
                <span className="w-28 flex-shrink-0 text-xs text-ink/60 truncate" title={stage.label}>{stage.label}</span>
                <div className="flex-1 h-5 bg-muted rounded-full overflow-hidden">
                  <style nonce={nonce}>{`[data-funnel-bar="${stage.key.replace(/[^a-zA-Z0-9]/g, "")}"]{width:${(stage.count / funnelMax) * 100}%}`}</style>
                  <div
                    data-funnel-bar={stage.key.replace(/[^a-zA-Z0-9]/g, "")}
                    className="h-full bg-teal rounded-full transition-all"
                  />
                </div>
                <span className="w-8 flex-shrink-0 text-right font-mono text-xs font-semibold text-ink">{stage.count}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <h3 className="text-sm font-semibold text-ink mb-3">By listing</h3>
      {listings.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">
          No listings yet — <Link href="/recruiter/post-job" className="font-semibold text-ink/60 hover:text-ink hover:underline">post your first job</Link>.
        </div>
      )}
      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
              <th className="px-5 py-3">Listing</th>
              <th className="px-5 py-3">Views</th>
              <th className="px-5 py-3">Applicants</th>
              <th className="px-5 py-3">Conversion</th>
              <th className="px-5 py-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {listings.map((l) => {
              const conversion = l.views > 0 ? Math.round((l._count.applications / l.views) * 1000) / 10 : 0;
              return (
                <tr key={l.id} className="border-t border-line">
                  <td className="px-5 py-3 font-medium text-ink">{l.title}</td>
                  <td className="px-5 py-3 text-ink/65">{l.views}</td>
                  <td className="px-5 py-3 text-ink/65">{l._count.applications}</td>
                  <td className="px-5 py-3 text-ink/65">{conversion}%</td>
                  <td className="px-5 py-3 text-xs">
                    <span className={`font-mono px-2 py-1 rounded-md ${l.status === "PUBLISHED" ? "bg-teal/10 text-teal" : "bg-muted text-ink/50"}`}>
                      {opportunityStatusLabel(l.status)}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
