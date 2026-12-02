"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import ApplicantRow from "./ApplicantRow";
import BulkSendAssessment from "./BulkSendAssessment";
import { PIPELINE_COLUMNS } from "./pipeline";
import type { Application } from "./types";

// The list view's bulk-action counterpart to KanbanBoard's per-column
// "Move all to..." — a recruiter here selects an arbitrary subset (not
// necessarily one whole pipeline stage) and moves, tags, or sends an
// assessment to them in one call.
//
// Only the list view has this. The Kanban board's bulk action is per-column
// ("move this whole stage"), and "send an assessment to everyone in a stage"
// is a different, riskier gesture than picking people deliberately — which
// is what a batch of emails to real candidates should require.
export default function ApplicantListView({ applications }: { applications: Application[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkTarget, setBulkTarget] = useState("");
  const [bulkTag, setBulkTag] = useState("");
  const [bulkPending, setBulkPending] = useState(false);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearSelection() {
    setSelected(new Set());
    setBulkTarget("");
    setBulkTag("");
  }

  async function runBulkAction(body: Record<string, unknown>, confirmMessage?: string) {
    if (selected.size === 0) return;
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    setBulkPending(true);
    try {
      const res = await fetch("/api/recruiter/applications/bulk-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationIds: Array.from(selected), ...body }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "Couldn't update those candidates — please retry.");
        return;
      }
      clearSelection();
    } catch {
      alert("Couldn't reach the server — check your connection and try again.");
    } finally {
      setBulkPending(false);
      router.refresh();
    }
  }

  function handleMove() {
    if (!bulkTarget) return;
    const targetLabel = PIPELINE_COLUMNS.find((c) => c.dropStatus === bulkTarget)?.label || bulkTarget;
    runBulkAction(
      { status: bulkTarget },
      `Move ${selected.size} candidate${selected.size === 1 ? "" : "s"} to "${targetLabel}"?` +
        (bulkTarget === "REJECTED" ? " Each will get the same rejection email — this can't be undone in bulk." : "")
    );
  }

  function handleTag() {
    const tag = bulkTag.trim();
    if (!tag) return;
    runBulkAction({ addTag: tag });
  }

  return (
    <div>
      {selected.size > 0 && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 bg-ink text-white rounded-xl px-4 py-2.5 mb-3">
          <span className="text-xs font-semibold">{selected.size} selected</span>
          <select
            aria-label="Move selected to..."
            value={bulkTarget}
            onChange={(e) => setBulkTarget(e.target.value)}
            className="text-xs border border-white/20 rounded-lg px-2 py-1.5 bg-white/10 text-white"
          >
            <option value="" className="text-ink">Move to...</option>
            {PIPELINE_COLUMNS.map((c) => (
              <option key={c.key} value={c.dropStatus} className="text-ink">{c.label}</option>
            ))}
          </select>
          <button onClick={handleMove} disabled={bulkPending || !bulkTarget} className="text-xs font-semibold text-gold disabled:opacity-40">
            Apply
          </button>
          <span className="w-px h-4 bg-white/20" />
          <input
            value={bulkTag}
            onChange={(e) => setBulkTag(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleTag(); } }}
            placeholder="Add tag..."
            aria-label="Tag to add to selected candidates"
            className="text-xs border border-white/20 rounded-lg px-2 py-1.5 bg-white/10 text-white placeholder:text-white/40 w-32"
          />
          <button onClick={handleTag} disabled={bulkPending || !bulkTag.trim()} className="text-xs font-semibold text-gold disabled:opacity-40">
            Apply
          </button>
          <span className="w-px h-4 bg-white/20" />
          <BulkSendAssessment applicationIds={Array.from(selected)} onSent={clearSelection} />
          <button onClick={clearSelection} className="text-xs text-white/60 hover:text-white ml-auto">
            Clear selection
          </button>
        </div>
      )}

      <div className="space-y-3">
        {applications.map((a) => (
          <ApplicantRow
            key={a.id}
            id={a.id}
            name={a.name}
            email={a.email}
            gender={a.gender}
            status={a.status}
            recruiterNotes={a.recruiterNotes}
            interviewRound={a.interviewRound}
            interviewScheduledAt={a.interviewScheduledAt}
            interviewConfirmedAt={a.interviewConfirmedAt}
            interviewScore={a.interviewScore}
            screeningAnswers={a.screeningAnswers}
            skillMatch={a.skillMatch}
            matchScore={a.matchScore}
            aiFitSummary={a.aiFitSummary}
            tags={a.tags}
            viewedAt={a.viewedAt}
            withdrawnAt={a.withdrawnAt}
            currentOffer={a.currentOffer}
            screening={a.screening}
            assessment={a.assessment}
            selected={selected.has(a.id)}
            onToggleSelect={() => toggle(a.id)}
          />
        ))}
      </div>
    </div>
  );
}
