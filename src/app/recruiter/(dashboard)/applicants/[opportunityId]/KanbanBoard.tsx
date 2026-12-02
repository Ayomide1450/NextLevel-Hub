"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import ApplicantRow from "./ApplicantRow";
import { PIPELINE_COLUMNS } from "./pipeline";
import type { Application } from "./types";

// Operates only on whatever page of applicants the server already handed it
// (see the applicants page's PAGE_SIZE) — gender/status filtering happens
// server-side now (ApplicantFilters), not here. Native HTML5 drag-and-drop —
// deliberately not a library, since installing one isn't possible in this
// environment. This IS desktop-only by nature (the HTML5 Drag and Drop API
// has no real touch-device support), which is exactly why the click-to-move
// status dropdown inside each card is kept as the universal fallback —
// mobile recruiters lose nothing, desktop recruiters gain a faster path.
export default function KanbanBoard({ applications }: { applications: Application[] }) {
  const router = useRouter();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [bulkPending, setBulkPending] = useState(false);
  const [bulkTarget, setBulkTarget] = useState<Record<string, string>>({});

  // Generalized "Reject all" — any column can bulk-move to any other stage,
  // not just reject. Reuses the same bulk-update endpoint Phase 1 built for
  // the original reject-all action.
  async function handleBulkMove(applicationIds: string[], columnKey: string, columnLabel: string, targetStatus: string) {
    if (applicationIds.length === 0 || !targetStatus) return;
    const targetLabel = PIPELINE_COLUMNS.find((c) => c.dropStatus === targetStatus)?.label || targetStatus;
    const confirmed = window.confirm(
      `Move all ${applicationIds.length} candidate${applicationIds.length === 1 ? "" : "s"} from "${columnLabel}" to "${targetLabel}"?` +
        (targetStatus === "REJECTED" ? " Each will get the same rejection email — this can't be undone in bulk." : "")
    );
    if (!confirmed) return;

    setBulkPending(true);
    try {
      const res = await fetch("/api/recruiter/applications/bulk-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationIds, status: targetStatus }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "Couldn't move that column — please retry.");
      }
    } catch {
      alert("Couldn't reach the server — check your connection and try again.");
    } finally {
      setBulkPending(false);
      setBulkTarget((t) => ({ ...t, [columnKey]: "" }));
      router.refresh();
    }
  }

  async function handleDrop(newStatus: string) {
    setDragOverColumn(null);
    if (!draggingId || pending) return;
    const app = applications.find((a) => a.id === draggingId);
    if (!app || app.status === newStatus) {
      setDraggingId(null);
      return;
    }
    setPending(true);
    try {
      const res = await fetch(`/api/recruiter/applications/${draggingId}/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      if (!res.ok) alert("Couldn't move that candidate — please try again.");
    } catch {
      alert("Couldn't reach the server — check your connection and try again.");
    } finally {
      setPending(false);
      setDraggingId(null);
      router.refresh();
    }
  }

  return (
    <div>
      <div className="flex gap-4 overflow-x-auto pb-4 -mx-1 px-1">
      {PIPELINE_COLUMNS.map((col) => {
        const colApplications = applications.filter((a) => (col.statuses as readonly string[]).includes(a.status));
        const isDragOver = dragOverColumn === col.key;
        return (
          <div
            key={col.key}
            className="flex-shrink-0 w-[320px]"
            onDragOver={(e) => {
              e.preventDefault(); // required to allow a drop at all
              setDragOverColumn(col.key);
            }}
            onDragLeave={() => setDragOverColumn((c) => (c === col.key ? null : c))}
            onDrop={(e) => {
              e.preventDefault();
              handleDrop(col.dropStatus);
            }}
          >
            <div className="flex items-center justify-between mb-3 px-1">
              <h3 className="font-mono text-[11px] uppercase tracking-[0.1em] text-ink/50">{col.label}</h3>
              <div className="flex items-center gap-1.5">
                {colApplications.length > 0 && (
                  <>
                    <select
                      aria-label={`Move everyone in ${col.label} to...`}
                      value={bulkTarget[col.key] || ""}
                      onChange={(e) => setBulkTarget((t) => ({ ...t, [col.key]: e.target.value }))}
                      className="text-[10px] border border-line-2 rounded px-1 py-0.5 bg-white text-ink/50 max-w-[90px]"
                    >
                      <option value="">Move all to...</option>
                      {PIPELINE_COLUMNS.filter((c) => c.key !== col.key).map((c) => (
                        <option key={c.key} value={c.dropStatus}>{c.label}</option>
                      ))}
                    </select>
                    <button
                      onClick={() => handleBulkMove(colApplications.map((a) => a.id), col.key, col.label, bulkTarget[col.key])}
                      disabled={bulkPending || !bulkTarget[col.key]}
                      className="text-[10px] font-semibold text-teal disabled:opacity-30 flex-shrink-0"
                    >
                      Go
                    </button>
                  </>
                )}
                <span className="font-mono text-[11px] font-semibold bg-muted text-ink/65 w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0">
                  {colApplications.length}
                </span>
              </div>
            </div>
            <div className={`space-y-3 min-h-[80px] rounded-2xl transition-colors ${isDragOver ? "bg-teal/5 ring-2 ring-teal/30" : ""}`}>
              {colApplications.length === 0 && (
                <div className="border-2 border-dashed border-line rounded-2xl h-20 flex items-center justify-center text-xs text-ink/30">
                  {isDragOver ? "Drop here" : "No one here yet"}
                </div>
              )}
              {colApplications.map((a) => (
                <div
                  key={a.id}
                  draggable
                  onDragStart={() => setDraggingId(a.id)}
                  onDragEnd={() => setDraggingId(null)}
                  className={`cursor-grab active:cursor-grabbing transition-opacity ${draggingId === a.id ? "opacity-40" : ""}`}
                >
                  <ApplicantRow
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
                  />
                </div>
              ))}
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
}
