"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

type PendingChange = { id: string; field: string; oldValue: string | null; newValue: string | null };

const FIELD_LABELS: Record<string, string> = {
  deadline: "Deadline",
  eligibility: "Eligibility",
  benefits: "Benefits",
  description: "Description",
  documentsNeeded: "Documents needed",
  applyUrl: "Apply URL",
};

/**
 * Shown on the edit page for an already-PUBLISHED opportunity that a
 * re-crawl found changed on its source page — see
 * Opportunity.hasPendingSourceChanges / OpportunityChange. The live fields
 * are deliberately untouched until the admin explicitly applies (or
 * dismisses) this diff — never a silent change to something already public.
 */
export default function SourceChangesPanel({ opportunityId, changes }: { opportunityId: string; changes: PendingChange[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"apply" | "dismiss" | null>(null);
  const [error, setError] = useState("");

  async function act(action: "apply" | "dismiss") {
    setBusy(action);
    setError("");
    const res = await fetch(`/api/admin/opportunities/${opportunityId}/apply-source-changes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    setBusy(null);
    if (!res.ok) {
      const data = await res.json();
      setError(data.error || "Something went wrong.");
      return;
    }
    router.refresh();
  }

  if (changes.length === 0) return null;

  return (
    <div className="max-w-[1100px] bg-gold/5 border border-gold/30 rounded-2xl p-6 mb-6">
      <div className="flex items-center justify-between mb-3.5">
        <h3 className="text-sm font-semibold text-ink">The source page changed since this was published</h3>
        <span className="font-mono text-[11px] font-semibold px-2 py-1 rounded-md bg-gold/15 text-gold-deep">{changes.length} field(s)</span>
      </div>
      {error && <div className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5 mb-3">{error}</div>}
      <div className="space-y-3 mb-4">
        {changes.map((c) => (
          <div key={c.id} className="bg-white border border-line rounded-xl p-3.5 text-[13px]">
            <div className="font-semibold text-ink mb-1.5">{FIELD_LABELS[c.field] || c.field}</div>
            <div className="grid sm:grid-cols-2 gap-2.5">
              <div>
                <div className="font-mono text-[10px] uppercase text-ink/40 mb-1">Current (live)</div>
                <div className="text-ink/60 whitespace-pre-wrap">{c.oldValue || "—"}</div>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase text-teal mb-1">Detected on source</div>
                <div className="text-ink/80 whitespace-pre-wrap">{c.newValue || "—"}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="flex gap-2.5">
        <button onClick={() => act("apply")} disabled={busy !== null} className="bg-teal text-white font-semibold text-sm px-5 py-2.5 rounded-xl disabled:opacity-60">
          {busy === "apply" ? "Applying..." : "Apply these changes"}
        </button>
        <button onClick={() => act("dismiss")} disabled={busy !== null} className="border-[1.5px] border-line-2 text-ink/70 font-semibold text-sm px-5 py-2.5 rounded-xl disabled:opacity-60">
          {busy === "dismiss" ? "Dismissing..." : "Dismiss — keep current"}
        </button>
      </div>
    </div>
  );
}
