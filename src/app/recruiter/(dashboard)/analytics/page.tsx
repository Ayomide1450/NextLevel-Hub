import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

export default async function RecruiterAnalyticsPage() {
  const session = await auth();
  const listings = session?.user?.id
    ? await prisma.opportunity.findMany({
        where: { submittedBy: session.user.id },
        orderBy: { views: "desc" },
        include: { _count: { select: { applications: true } } },
      })
    : [];

  const totalViews = listings.reduce((sum, l) => sum + l.views, 0);
  const totalApplicants = listings.reduce((sum, l) => sum + l._count.applications, 0);
  const overallConversion = totalViews > 0 ? Math.round((totalApplicants / totalViews) * 1000) / 10 : 0;

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Analytics</h2>
      <p className="text-sm text-ink/60 mb-6">Views and applicant conversion across your listings.</p>

      <div className="grid sm:grid-cols-3 gap-4 mb-8">
        <div className="bg-white border border-line rounded-2xl p-5">
          <div className="font-mono text-[11px] uppercase text-ink/50">Total views</div>
          <div className="text-2xl font-semibold text-ink mt-1">{totalViews}</div>
        </div>
        <div className="bg-white border border-line rounded-2xl p-5">
          <div className="font-mono text-[11px] uppercase text-ink/50">Total applicants</div>
          <div className="text-2xl font-semibold text-ink mt-1">{totalApplicants}</div>
        </div>
        <div className="bg-white border border-line rounded-2xl p-5">
          <div className="font-mono text-[11px] uppercase text-ink/50">Conversion rate</div>
          <div className="text-2xl font-semibold text-ink mt-1">{overallConversion}%</div>
        </div>
      </div>

      <h3 className="text-sm font-semibold text-ink mb-3">By listing</h3>
      {listings.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">No listings yet.</div>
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
                  <td className="px-5 py-3 text-ink/60">{l.views}</td>
                  <td className="px-5 py-3 text-ink/60">{l._count.applications}</td>
                  <td className="px-5 py-3 text-ink/60">{conversion}%</td>
                  <td className="px-5 py-3 text-xs">
                    <span className={`font-mono px-2 py-1 rounded-md ${l.status === "PUBLISHED" ? "bg-teal/10 text-teal" : "bg-muted text-ink/50"}`}>
                      {l.status}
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
