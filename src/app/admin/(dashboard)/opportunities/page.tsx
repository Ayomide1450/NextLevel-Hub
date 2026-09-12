import Link from "next/link";
import ClientRedirect from "@/components/ClientRedirect";
import { prisma } from "@/lib/prisma";
import { formatDateOnly } from "@/lib/format";
import { getVerifiedAdmin } from "@/lib/admin-session";
import DeleteOpportunityButton from "@/components/ui/DeleteOpportunityButton";
import Pagination from "@/components/ui/Pagination";
import { categoryLabels } from "@/lib/opportunity-category-labels";
import { opportunityStatusLabel } from "@/lib/opportunity-status-labels";
import { NEVER_LIVE_STATUSES } from "@/lib/deletion-workflow";

const PAGE_SIZE = 25;

const STATUS_STYLE: Record<string, string> = {
  PUBLISHED: "bg-teal/10 text-teal",
  PENDING: "bg-gold/10 text-gold-deep",
  REJECTED: "bg-coral/10 text-coral",
  DELETED: "bg-muted text-ink/40",
  AI_DRAFT: "bg-muted text-ink/50",
  PENDING_DELETION: "bg-gold/10 text-gold-deep",
  RECOMMENDED_DELETION: "bg-coral/10 text-coral",
};

export default async function AdminOpportunitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  // A JWT can outlive the row it points to (e.g. after an admin account is
  // removed/demoted) — re-verify against the DB like deletion-requests and
  // opportunity-reports already do, instead of relying solely on the
  // middleware's JWT-level accountType check.
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return <ClientRedirect to="/admin" />;

  const { page } = await searchParams;
  const currentPage = Math.max(1, parseInt(page || "1", 10) || 1);

  const [opportunities, total] = await Promise.all([
    prisma.opportunity.findMany({
      orderBy: { createdAt: "desc" },
      skip: (currentPage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.opportunity.count(),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h2 className="font-display text-2xl text-ink font-semibold">Manage opportunities ({total})</h2>
        <Link href="/admin/opportunities/new" className="bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl">+ New opportunity</Link>
      </div>

      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
              <th className="px-5 py-3">Title</th>
              <th className="px-5 py-3">Category</th>
              <th className="px-5 py-3">Deadline</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3">Posted by</th>
              <th className="px-5 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {opportunities.map((o) => (
              <tr key={o.id} className="border-t border-line">
                <td className="px-5 py-3 font-medium text-ink">{o.title}</td>
                <td className="px-5 py-3 text-ink/65">{categoryLabels[o.category] ?? o.category}</td>
                <td className="px-5 py-3 text-ink/65 font-mono text-xs">{o.deadline ? formatDateOnly(o.deadline) : "No deadline"}</td>
                <td className="px-5 py-3 space-x-1.5 whitespace-nowrap">
                  <span className={`font-mono text-[11px] font-semibold px-2 py-1 rounded-md ${STATUS_STYLE[o.status] ?? "bg-muted text-ink/50"}`}>
                    {opportunityStatusLabel(o.status)}
                  </span>
                  {o.freshnessFlag === "UNCLEAR" && (
                    <span className="font-mono text-[11px] font-semibold px-2 py-1 rounded-md bg-coral/10 text-coral" title="The crawler couldn't confidently tell if this listing is still open — verify before publishing.">
                      Needs freshness check
                    </span>
                  )}
                  {o.hasPendingSourceChanges && (
                    <span className="font-mono text-[11px] font-semibold px-2 py-1 rounded-md bg-gold/10 text-gold-deep" title="The source page changed since this was published — review the diff.">
                      Source changed
                    </span>
                  )}
                </td>
                <td className="px-5 py-3 text-ink/65 text-xs">{o.postedByAdminName || "—"}</td>
                <td className="px-5 py-3 text-right space-x-3">
                  <Link href={`/admin/opportunities/${o.id}/edit`} className="text-teal font-semibold text-xs">Edit</Link>
                  {o.status === "PUBLISHED" || NEVER_LIVE_STATUSES.includes(o.status as (typeof NEVER_LIVE_STATUSES)[number]) ? (
                    <DeleteOpportunityButton id={o.id} viewerRole={admin.role} status={o.status} />
                  ) : o.status === "PENDING_DELETION" || o.status === "RECOMMENDED_DELETION" ? (
                    <span className="text-ink/30 text-xs">Deletion in review</span>
                  ) : (
                    <span className="text-ink/30 text-xs">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
      <Pagination currentPage={currentPage} totalPages={totalPages} />
    </div>
  );
}
