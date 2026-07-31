import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { formatDateOnly } from "@/lib/format";
import { getVerifiedAdmin } from "@/lib/admin-session";
import DeleteOpportunityButton from "@/components/ui/DeleteOpportunityButton";
import Pagination from "@/components/ui/Pagination";

const PAGE_SIZE = 25;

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
  if (!admin) redirect("/admin");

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
                <td className="px-5 py-3 text-ink/65">{o.category.replace("_", " ")}</td>
                <td className="px-5 py-3 text-ink/65 font-mono text-xs">{o.deadline ? formatDateOnly(o.deadline) : "No deadline"}</td>
                <td className="px-5 py-3">
                  <span className="font-mono text-[11px] font-semibold px-2 py-1 rounded-md bg-teal/10 text-teal">{o.status}</span>
                </td>
                <td className="px-5 py-3 text-ink/65 text-xs">{o.postedByAdminName || "—"}</td>
                <td className="px-5 py-3 text-right space-x-3">
                  <Link href={`/admin/opportunities/${o.id}/edit`} className="text-teal font-semibold text-xs">Edit</Link>
                  {o.status === "PUBLISHED" ? (
                    <DeleteOpportunityButton id={o.id} viewerRole={admin.role} />
                  ) : (
                    <span className="text-ink/30 text-xs">Deletion in review</span>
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
