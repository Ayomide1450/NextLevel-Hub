"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatDateTime } from "@/lib/format";

const ACTION_LABEL: Record<string, string> = {
  suspend: "Suspend account",
  "force-reset": "Force password reset",
  "logout-everywhere": "Log out everywhere",
};

export default function SecurityRequestRow({
  id, action, reason, requestedByName, createdAt, targetName, targetEmail,
}: {
  id: string; action: string; reason: string | null; requestedByName: string; createdAt: string; targetName: string; targetEmail: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handle(decision: "approve" | "reject") {
    setLoading(true);
    const res = await fetch(`/api/admin/security-requests/${id}/${decision}`, { method: "POST" });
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
          <h3 className="font-semibold text-ink text-sm">{ACTION_LABEL[action] || action}</h3>
          <p className="text-xs text-ink/50">Target: {targetName} ({targetEmail})</p>
          <p className="text-xs text-ink/50">Requested by {requestedByName} · {formatDateTime(createdAt)}</p>
          {reason && <p className="text-xs text-ink/65 mt-1.5 italic">&quot;{reason}&quot;</p>}
        </div>
        <div className="flex gap-2">
          <button onClick={() => handle("approve")} disabled={loading} className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60">
            Approve
          </button>
          <button onClick={() => handle("reject")} disabled={loading} className="border border-line-2 text-ink/65 text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60">
            Reject
          </button>
        </div>
      </div>
    </div>
  );
}
