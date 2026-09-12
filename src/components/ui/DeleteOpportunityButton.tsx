"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { NEVER_LIVE_STATUSES } from "@/lib/deletion-workflow";

export default function DeleteOpportunityButton({ id, viewerRole, status }: { id: string; viewerRole?: string; status: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  // WEB_MASTER deletes immediately regardless of status (see
  // src/app/api/opportunities/[id]/route.ts DELETE). Everyone else still
  // deletes immediately too, but only for a status that was never actually
  // public (AI draft, a recruiter's pending submission, already rejected) —
  // the approval chain only exists to protect already-*live* content, which
  // doesn't apply here. Anything else (PUBLISHED) still goes through
  // request -> recommend -> approve.
  const isNeverLive = NEVER_LIVE_STATUSES.includes(status as (typeof NEVER_LIVE_STATUSES)[number]);
  const isImmediate = viewerRole === "WEB_MASTER" || isNeverLive;

  async function handleRequestDeletion() {
    const confirmMsg = viewerRole === "WEB_MASTER"
      ? "Delete this opportunity now? This is immediate and permanent for your admin rank — no approval step."
      : isNeverLive
        ? "Delete this listing now? It was never published, so no approval step is needed — this can't be undone."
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
