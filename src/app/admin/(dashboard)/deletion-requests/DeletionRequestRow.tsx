"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { hasAdminRank, type AdminRole } from "@/lib/admin-roles";
import { formatDateOnly } from "@/lib/format";

type Item = {
  id: string;
  title: string;
  organization: string;
  status: string;
  requestedByName: string | null;
  requestedAt: string | null;
  recommendedByName: string | null;
  recommendedAt: string | null;
};

export default function DeletionRequestRow({ item, viewerRole }: { item: Item; viewerRole: AdminRole }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function act(action: "recommend-deletion" | "reject-deletion" | "approve-deletion") {
    setLoading(true);
    const res = await fetch(`/api/opportunities/${item.id}/${action}`, { method: "POST" });
    setLoading(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "Couldn't complete that action — please try again.");
      return;
    }
    router.refresh();
  }

  const isPending = item.status === "PENDING_DELETION";
  const isRecommended = item.status === "RECOMMENDED_DELETION";

  return (
    <div className="bg-white border border-line rounded-2xl p-5">
      <div className="flex justify-between items-start mb-2">
        <div>
          <h3 className="font-semibold text-ink text-sm">{item.title}</h3>
          <p className="text-xs text-ink/50">{item.organization}</p>
        </div>
        <span
          className={`font-mono text-[10px] font-semibold px-2 py-1 rounded-md ${
            isPending ? "bg-gold/10 text-gold" : "bg-teal/10 text-teal"
          }`}
        >
          {isPending ? "Needs a Manager to recommend" : "Recommended — needs Master approval"}
        </span>
      </div>
      <p className="text-[11px] text-ink/40 mb-2">
        {isPending
          ? "By design, this can't skip to final deletion yet — even a Master account requesting this needs a separate Manager to recommend it first, so no single admin can unilaterally delete content."
          : "One more step — a Master needs to give final approval below before this is actually deleted."}
      </p>

      <div className="text-xs text-ink/50 mb-4 space-y-0.5">
        {item.requestedByName && (
          <p>Requested by <strong>{item.requestedByName}</strong>{item.requestedAt && ` on ${formatDateOnly(item.requestedAt)}`}</p>
        )}
        {item.recommendedByName && (
          <p>Recommended by <strong>{item.recommendedByName}</strong>{item.recommendedAt && ` on ${formatDateOnly(item.recommendedAt)}`}</p>
        )}
      </div>

      <div className="flex gap-2">
        {isPending && hasAdminRank(viewerRole, "MANAGER") && (
          <button
            onClick={() => act("recommend-deletion")}
            disabled={loading}
            className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
          >
            Recommend for approval
          </button>
        )}
        {isRecommended && hasAdminRank(viewerRole, "MASTER") && (
          <button
            onClick={() => act("approve-deletion")}
            disabled={loading}
            className="bg-coral text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
          >
            Approve deletion (final)
          </button>
        )}
        {isRecommended && !hasAdminRank(viewerRole, "MASTER") && (
          <span className="text-xs text-ink/40 italic py-2">Waiting on a Master Admin to finalize.</span>
        )}
        {hasAdminRank(viewerRole, "MANAGER") && (
          <button
            onClick={() => act("reject-deletion")}
            disabled={loading}
            className="border border-line-2 text-ink/65 text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
          >
            Reject — keep published
          </button>
        )}
      </div>
    </div>
  );
}
