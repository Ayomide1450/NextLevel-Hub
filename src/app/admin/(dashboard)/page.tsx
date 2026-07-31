import { prisma } from "@/lib/prisma";
import { formatDateTime } from "@/lib/format";

export default async function AdminOverviewPage() {
  // Sequential, not Promise.all: this used to fire 11 queries at once on
  // every single admin page load — the same connection-pool-exhaustion
  // pattern that caused a production incident on the homepage, but hit far
  // more often since this is the first page every admin lands on.
  const userCount = await prisma.user.count();
  const opportunityCount = await prisma.opportunity.count();
  const applicationCount = await prisma.application.count();
  // role alone misses every real paying customer — grantPremiumForReference()
  // (src/lib/premium.ts) only ever extends premiumUntil, never flips role.
  const premiumCount = await prisma.user.count({ where: { OR: [{ role: "PREMIUM" }, { premiumUntil: { gt: new Date() } }] } });
  const pendingSubmissions = await prisma.opportunity.count({ where: { status: "PENDING" } });
  const pendingDeletions = await prisma.opportunity.count({ where: { status: { in: ["PENDING_DELETION", "RECOMMENDED_DELETION"] } } });
  const pendingReports = await prisma.opportunityReport.count({ where: { status: "PENDING" } });
  const pendingSecurityRequests = await prisma.securityActionRequest.count({ where: { status: "PENDING" } });
  const pendingAnnouncementRequests = await prisma.announcementRequest.count({ where: { status: "PENDING" } });
  const pendingCampaignSends = await prisma.campaign.count({ where: { status: "PENDING_APPROVAL" } });
  const recentAuditLog = await prisma.adminAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: 6 });

  const attentionItems = [
    { label: "Submissions to review", value: pendingSubmissions, href: "/admin/submissions" },
    { label: "Deletion requests", value: pendingDeletions, href: "/admin/deletion-requests" },
    { label: "Reported listings", value: pendingReports, href: "/admin/opportunity-reports" },
    { label: "Security requests", value: pendingSecurityRequests, href: "/admin/security-requests" },
    { label: "Pending broadcasts", value: pendingAnnouncementRequests + pendingCampaignSends, href: "/admin/security-requests" },
  ].filter((i) => i.value > 0);

  const stats = [
    { label: "Total users", value: userCount },
    { label: "Premium users", value: premiumCount },
    { label: "Opportunities", value: opportunityCount },
    { label: "Applications tracked", value: applicationCount },
  ];

  return (
    <div>
      <div className="flex items-center gap-2.5 mb-1">
        <span className="w-1.5 h-1.5 rounded-full bg-gold" />
        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink/40">Admin Console</span>
      </div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-6">Overview</h2>

      <div className="bg-ink rounded-[20px] p-6 text-white shadow-[0_30px_60px_-30px_rgba(18,32,59,0.55)] mb-8">
        <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-4">
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold">Needs Your Attention</span>
          {attentionItems.length === 0 && (
            <span className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-teal-light">
              <span className="w-1.5 h-1.5 rounded-full bg-teal-light" /> All clear
            </span>
          )}
        </div>
        {attentionItems.length === 0 ? (
          <p className="text-sm text-white/40 py-2">Nothing pending review right now.</p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3">
            {attentionItems.map((item) => (
              <a key={item.label} href={item.href} className="flex items-center justify-between bg-white/5 hover:bg-white/10 rounded-xl px-4 py-3 transition-colors">
                <span className="text-sm text-white/80">{item.label}</span>
                <span className="font-mono text-lg font-semibold text-gold">{item.value}</span>
              </a>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {stats.map((c) => (
          <div key={c.label} className="bg-white border border-line rounded-2xl p-5">
            <div className="font-mono text-[11px] uppercase tracking-wide text-ink/50">{c.label}</div>
            <div className="font-display text-2xl sm:text-3xl font-semibold text-ink mt-2">{c.value}</div>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2 mb-3">
        <span className="w-1 h-1 rounded-full bg-ink/30" />
        <h3 className="text-sm font-semibold text-ink">Recent admin activity</h3>
      </div>
      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        {recentAuditLog.length === 0 && <p className="p-5 text-sm text-ink/40 text-center">No actions logged yet.</p>}
        {recentAuditLog.map((a, i) => (
          <div key={a.id} className={`px-5 py-3 text-xs ${i !== recentAuditLog.length - 1 ? "border-b border-line" : ""}`}>
            <span className="font-semibold text-ink">{a.adminName}</span> — {a.action} — <span className="text-ink/40">{formatDateTime(a.createdAt)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
