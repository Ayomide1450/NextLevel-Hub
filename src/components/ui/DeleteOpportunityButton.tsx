"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function DeleteOpportunityButton({ id, viewerRole }: { id: string; viewerRole?: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  // WEB_MASTER is the one rank that deletes immediately (see
  // src/app/api/opportunities/[id]/route.ts DELETE) — everyone else only
  // files a request. Showing the "needs approval" copy to a WEB_MASTER admin
  // would be actively misleading about a click that's actually final.
  const isImmediate = viewerRole === "WEB_MASTER";

  async function handleRequestDeletion() {
    const confirmMsg = isImmediate
      ? "Delete this opportunity now? This is immediate and permanent for your admin rank — no approval step."
      : "Request deletion of this opportunity? A Manager and Master Admin will need to approve it before it's actually removed.";
    if (!confirm(confirmMsg)) return;
    setLoading(true);
    const res = await fetch(`/api/opportunities/${id}`, { method: "DELETE" });
    setLoading(false);
    if (!res.ok) {
      alert((await res.json().catch(() => ({}))).error || "Failed to request deletion.");
      return;
    }
    router.refresh();
  }

  return (
    <button onClick={handleRequestDeletion} disabled={loading} className="text-coral font-semibold text-xs disabled:opacity-60">
      {isImmediate ? "Delete now" : "Request deletion"}
    </button>
  );
}
