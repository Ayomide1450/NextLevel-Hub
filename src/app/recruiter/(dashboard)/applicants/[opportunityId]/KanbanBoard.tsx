"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import ApplicantRow from "./ApplicantRow";

type Application = {
  id: string; name: string; email: string; gender: string | null; status: string; recruiterNotes: string | null;
  interviewRound: number; interviewScheduledAt: string | null; interviewScore: number | null;
  screeningAnswers: { question: string; answer: string }[];
  skillMatch: { matchedSkills: string[]; totalSkills: number; percentage: number };
};

const PIPELINE_COLUMNS = [
  { key: "APPLIED", label: "Applied", statuses: ["INTERESTED", "PREPARING", "APPLIED"], dropStatus: "APPLIED" },
  { key: "UNDER_REVIEW", label: "Under Review", statuses: ["UNDER_REVIEW"], dropStatus: "UNDER_REVIEW" },
  { key: "SHORTLISTED", label: "Shortlisted", statuses: ["SHORTLISTED"], dropStatus: "SHORTLISTED" },
  { key: "ASSESSMENT", label: "Assessment", statuses: ["ASSESSMENT"], dropStatus: "ASSESSMENT" },
  { key: "INTERVIEW", label: "Interview", statuses: ["INTERVIEW"], dropStatus: "INTERVIEW" },
  { key: "FINAL_INTERVIEW", label: "Final Interview", statuses: ["FINAL_INTERVIEW"], dropStatus: "FINAL_INTERVIEW" },
  { key: "OFFER", label: "Offer", statuses: ["OFFER"], dropStatus: "OFFER" },
  { key: "ACCEPTED", label: "Accepted", statuses: ["ACCEPTED"], dropStatus: "ACCEPTED" },
  { key: "REJECTED", label: "Rejected", statuses: ["REJECTED"], dropStatus: "REJECTED" },
];

// Native HTML5 drag-and-drop — deliberately not a library, since installing
// one isn't possible in this environment. This IS desktop-only by nature
// (the HTML5 Drag and Drop API has no real touch-device support), which is
// exactly why the click-to-move status dropdown inside each card is kept as
// the universal fallback — mobile recruiters lose nothing, desktop
// recruiters gain a faster path.
export default function KanbanBoard({ applications: allApplications }: { applications: Application[] }) {
  const router = useRouter();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [bulkPending, setBulkPending] = useState(false);
  const [genderFilter, setGenderFilter] = useState("");

  // Only offer genders actually present among these applicants, not the
  // full GENDER_OPTIONS list — an empty "Non-binary" filter that always
  // shows zero results isn't useful.
  const availableGenders = Array.from(new Set(allApplications.map((a) => a.gender).filter((g): g is string => !!g))).sort();
  const applications = genderFilter ? allApplications.filter((a) => a.gender === genderFilter) : allApplications;

  async function handleBulkReject(applicationIds: string[], columnLabel: string) {
    if (applicationIds.length === 0) return;
    const confirmed = window.confirm(
      `Reject all ${applicationIds.length} candidate${applicationIds.length === 1 ? "" : "s"} in "${columnLabel}"? Each will get the same rejection email — this can't be undone in bulk.`
    );
    if (!confirmed) return;

    setBulkPending(true);
    try {
      const results = await Promise.all(
        applicationIds.map((id) =>
          fetch(`/api/recruiter/applications/${id}/update`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "REJECTED" }),
          }).then((res) => res.ok)
        )
      );
      const failed = results.filter((ok) => !ok).length;
      if (failed > 0) {
        alert(`${failed} of ${applicationIds.length} rejections failed to save — please retry those candidates.`);
      }
    } catch {
      alert("Couldn't reach the server — check your connection and try again.");
    } finally {
      setBulkPending(false);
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
      {availableGenders.length > 1 && (
        <div className="flex items-center gap-2 mb-4">
          <label className="text-xs font-semibold text-ink/50">Filter by gender</label>
          <select
            value={genderFilter}
            onChange={(e) => setGenderFilter(e.target.value)}
            className="border border-line-2 rounded-lg px-2.5 py-1.5 text-xs bg-white"
          >
            <option value="">All ({allApplications.length})</option>
            {availableGenders.map((g) => (
              <option key={g} value={g}>{g} ({allApplications.filter((a) => a.gender === g).length})</option>
            ))}
          </select>
        </div>
      )}
      <div className="flex gap-4 overflow-x-auto pb-4 -mx-1 px-1">
      {PIPELINE_COLUMNS.map((col) => {
        const colApplications = applications.filter((a) => col.statuses.includes(a.status));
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
              <div className="flex items-center gap-2">
                {colApplications.length > 0 && col.key !== "REJECTED" && col.key !== "ACCEPTED" && (
                  <button
                    onClick={() => handleBulkReject(colApplications.map((a) => a.id), col.label)}
                    disabled={bulkPending}
                    className="text-[10px] font-semibold text-ink/30 hover:text-coral disabled:opacity-40"
                    title={`Reject everyone in ${col.label}`}
                  >
                    Reject all
                  </button>
                )}
                <span className="font-mono text-[11px] font-semibold bg-muted text-ink/65 w-5 h-5 rounded-full flex items-center justify-center">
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
                    interviewScore={a.interviewScore}
                    screeningAnswers={a.screeningAnswers}
                    skillMatch={a.skillMatch}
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
