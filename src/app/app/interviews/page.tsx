"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { Mic, ArrowRight, Sparkles, Briefcase, Trash2 } from "lucide-react";
import UpgradeModal from "@/components/ui/UpgradeModal";

type SessionSummary = {
  id: string;
  type: string;
  role: string | null;
  status: string;
  overallScore: number | null;
  startedAt: string;
  completedAt: string | null;
  application: { opportunity: { title: string; organization: string } } | null;
};

const STATUS_LABEL: Record<string, string> = {
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  ABANDONED: "Abandoned",
};

function scoreTone(score: number | null) {
  if (score === null) return "text-ink/40";
  if (score >= 80) return "text-teal";
  if (score >= 60) return "text-gold";
  return "text-coral";
}

export default function InterviewsDashboardPage() {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [usage, setUsage] = useState<{ allowed: boolean; used: number; limit: number } | null>(null);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    fetch("/api/interviews")
      .then((res) => (res.ok ? res.json() : { sessions: [] }))
      .then((data) => setSessions(data.sessions ?? []))
      .catch(() => setSessions([]));
    fetch("/api/usage")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => data && setUsage(data.voiceInterview))
      .catch(() => {});
  }, []);

  const completed = (sessions ?? []).filter((s) => s.status === "COMPLETED" && s.overallScore !== null);
  const avgScore = completed.length > 0 ? Math.round(completed.reduce((a, s) => a + (s.overallScore ?? 0), 0) / completed.length) : null;
  const lastScore = completed[0]?.overallScore ?? null;

  function handleStartClick(e: React.MouseEvent) {
    if (usage && !usage.allowed) {
      e.preventDefault();
      setShowUpgradeModal(true);
    }
  }

  async function deleteInterview(id: string) {
    if (deletingId) return;
    if (!window.confirm("Delete this interview? Its report, transcript, and recordings will be permanently removed.")) return;

    setDeletingId(id);
    setDeleteError("");
    try {
      const res = await fetch(`/api/interviews/${id}`, { method: "DELETE" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't delete this interview.");
      setSessions((current) => current?.filter((session) => session.id !== id) ?? null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setDeletingId("");
    }
  }

  return (
    <div className="max-w-3xl">
      <div className="flex items-start justify-between mb-1 flex-wrap gap-3">
        <div>
          <h2 className="font-display text-2xl text-ink font-semibold">AI Voice Interview</h2>
          <p className="text-ink/65 text-sm mt-1">Practice out loud with an AI recruiter, then see exactly where you stand.</p>
        </div>
        <Link
          href="/app/interviews/new"
          onClick={handleStartClick}
          className="flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-5 py-3 rounded-xl whitespace-nowrap"
        >
          <Mic size={16} /> Start New Interview
        </Link>
      </div>

      {deleteError && (
        <div className="text-coral text-sm bg-coral/10 border border-coral/30 rounded-xl px-4 py-3 mt-4">{deleteError}</div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6 mb-8">
        <div className="bg-white border border-line rounded-2xl p-5">
          <div className="font-mono text-2xl font-semibold text-ink">{sessions?.filter((s) => s.status === "COMPLETED").length ?? "—"}</div>
          <div className="text-xs text-ink/50 mt-1">Interviews completed</div>
        </div>
        <div className="bg-white border border-line rounded-2xl p-5">
          <div className={`font-mono text-2xl font-semibold ${scoreTone(avgScore)}`}>{avgScore ?? "—"}</div>
          <div className="text-xs text-ink/50 mt-1">Average score</div>
        </div>
        <div className="bg-white border border-line rounded-2xl p-5">
          <div className={`font-mono text-2xl font-semibold ${scoreTone(lastScore)}`}>{lastScore ?? "—"}</div>
          <div className="text-xs text-ink/50 mt-1">Last score</div>
        </div>
      </div>

      {sessions === null && <p className="text-sm text-ink/40">Loading...</p>}

      {sessions !== null && sessions.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center">
          <Sparkles size={22} className="text-gold mx-auto mb-3" />
          <p className="text-sm text-ink/50">No interviews yet — start your first one above.</p>
        </div>
      )}

      {sessions !== null && sessions.length > 0 && (
        <div className="bg-white border border-line rounded-2xl overflow-hidden">
          {sessions.map((s, i) => (
            <div
              key={s.id}
              className={`flex items-center gap-3 hover:bg-muted/50 transition-colors ${
                i < sessions.length - 1 ? "border-b border-line" : ""
              }`}
            >
              <Link
                href={s.status === "COMPLETED" ? `/app/interviews/${s.id}/report` : `/app/interviews/${s.id}`}
                className="flex items-center justify-between gap-3 px-5 py-4 min-w-0 flex-1"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink truncate">
                    {s.role ? `${s.role} — ` : ""}
                    {s.type.replace(/_/g, " ")}
                  </div>
                  <div className="text-xs text-ink/40 mt-0.5">
                    {STATUS_LABEL[s.status] ?? s.status} · {new Date(s.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                  </div>
                  {s.application && (
                    <div className="flex items-center gap-1 text-[11px] font-semibold text-gold-deep mt-1">
                      <Briefcase size={11} /> Screening for {s.application.opportunity.organization}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`font-display font-semibold text-lg ${scoreTone(s.overallScore)}`}>{s.overallScore ?? "—"}</span>
                  <ArrowRight size={14} className="text-ink/30" />
                </div>
              </Link>
              <button
                type="button"
                aria-label={`Delete ${s.role || s.type.replace(/_/g, " ")} interview`}
                title="Delete interview"
                onClick={() => deleteInterview(s.id)}
                disabled={deletingId === s.id}
                className="text-ink/35 hover:text-coral disabled:opacity-40 mr-5 shrink-0"
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
      )}

      <UpgradeModal
        open={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        reason="You've used your free voice interview for this week. Upgrade for unlimited interviews, resume analyses, cover letters, and AI Coach messages."
      />
    </div>
  );
}
