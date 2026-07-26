import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { formatDateOnly } from "@/lib/format";
import DeleteOpportunityButton from "@/components/ui/DeleteOpportunityButton";

export default async function AdminOpportunitiesPage() {
  const opportunities = await prisma.opportunity.findMany({ orderBy: { createdAt: "desc" } });

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h2 className="font-display text-2xl text-ink font-semibold">Manage opportunities</h2>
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
                    <DeleteOpportunityButton id={o.id} />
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
    </div>
  );
}
