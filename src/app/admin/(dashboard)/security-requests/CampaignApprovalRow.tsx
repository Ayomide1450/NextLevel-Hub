"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

const AUDIENCE_LABEL: Record<string, string> = {
  ALL: "All users",
  USER: "Free users",
  PREMIUM: "Premium users",
};

export default function CampaignApprovalRow({
  id, title, message, audience, requestedByName,
}: {
  id: string; title: string; message: string; audience: string; requestedByName: string | null;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handle(decision: "approve-send" | "reject-send") {
    setLoading(true);
    const res = await fetch(`/api/admin/campaigns/${id}/${decision}`, { method: "POST" });
    setLoading(false);
    if (!res.ok) {
      alert((await res.json().catch(() => ({}))).error || "Couldn't complete that action — please try again.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-5">
      <div className="flex justify-between items-start mb-2">
        <div>
          <h3 className="font-semibold text-ink text-sm">{title}</h3>
          <p className="text-xs text-ink/50">Audience: {AUDIENCE_LABEL[audience] ?? audience} · Requested by {requestedByName || "Unknown"}</p>
          <p className="text-xs text-ink/65 mt-1.5 italic">&quot;{message}&quot;</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => handle("approve-send")} disabled={loading} className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60">
            Approve &amp; send
          </button>
          <button onClick={() => handle("reject-send")} disabled={loading} className="border border-line-2 text-ink/65 text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60">
            Reject
          </button>
        </div>
      </div>
    </div>
  );
}
