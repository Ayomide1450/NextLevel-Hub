"use client";
import { useState, useEffect, useId } from "react";
import { useParams, useRouter } from "next/navigation";
import { ChevronDown, Trophy, TrendingDown, Lightbulb, BookOpen, Briefcase, Trash2 } from "lucide-react";
import { useNonce } from "@/components/NonceProvider";

type SubScores = {
  contentRelevance: number;
  structureAndClarity: number;
  specificityAndExamples: number;
  communicationSkills: number;
  confidence: number;
  roleFit: number;
  professionalism: number;
};

type Report = {
  overallScore: number;
  subScores: SubScores;
  strengths: string[];
  weaknesses: string[];
  exampleBetterAnswers: { question: string; suggestion: string }[];
  resources: string[];
};

type Turn = { turnIndex: number; questionText: string; answerText: string | null };
type Session = {
  id: string;
  role: string | null;
  type: string;
  report: Report | null;
  turns: Turn[];
  application: { opportunity: { title: string; organization: string } } | null;
};

const SUB_SCORE_LABELS: Record<keyof SubScores, string> = {
  contentRelevance: "Content relevance",
  structureAndClarity: "Structure & clarity",
  specificityAndExamples: "Specificity & examples",
  communicationSkills: "Communication skills",
  confidence: "Confidence (from wording)",
  roleFit: "Role fit",
  professionalism: "Professionalism",
};

function scoreTone(score: number) {
  if (score >= 80) return "text-teal";
  if (score >= 60) return "text-gold";
  return "text-coral";
}

function barTone(score: number) {
  if (score >= 80) return "bg-teal";
  if (score >= 60) return "bg-gold";
  return "bg-coral";
}

export default function InterviewReportPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [showTranscript, setShowTranscript] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const nonce = useNonce();
  // Same nonce'd-<style> pattern as ApplicantRow's ScreeningReportCard —
  // see that file's comment.
  const pageId = useId().replace(/[^a-zA-Z0-9]/g, "");

  useEffect(() => {
    fetch(`/api/interviews/${params.id}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Interview not found.");
        return data as Session;
      })
      .then(setSession)
      .catch((err) => setError(err instanceof Error ? err.message : "Something went wrong."));
  }, [params.id]);

  async function deleteInterview() {
    if (deleting) return;
    if (!window.confirm("Delete this interview? Its report, transcript, and recordings will be permanently removed.")) return;

    setDeleting(true);
    setDeleteError("");
    try {
      const res = await fetch(`/api/interviews/${params.id}`, { method: "DELETE" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't delete this interview.");
      router.push("/app/interviews");
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Something went wrong.");
      setDeleting(false);
    }
  }

  if (error) {
    return <div className="text-coral text-sm bg-coral/10 border border-coral/30 rounded-xl px-4 py-3 max-w-2xl">{error}</div>;
  }

  if (!session) {
    return <p className="text-sm text-ink/40">Loading your report...</p>;
  }

  const { report } = session;
  if (!report) {
    return <p className="text-sm text-ink/40">This interview hasn&apos;t been scored yet.</p>;
  }

  return (
    <div className="max-w-2xl">
      <p className="font-mono text-xs uppercase tracking-wide text-ink/40 mb-1.5">
        {session.role ? `${session.role} — ` : ""}
        {session.type.replace(/_/g, " ")}
      </p>
      <div className="flex items-start justify-between gap-4 mb-6">
        <h2 className="font-display text-2xl text-ink font-semibold">Interview report</h2>
        <button
          type="button"
          onClick={deleteInterview}
          disabled={deleting}
          className="flex items-center gap-1.5 text-sm font-semibold text-ink/50 hover:text-coral disabled:opacity-50"
        >
          <Trash2 size={15} /> {deleting ? "Deleting..." : "Delete interview"}
        </button>
      </div>

      {deleteError && (
        <div className="text-coral text-sm bg-coral/10 border border-coral/30 rounded-xl px-4 py-3 mb-5">{deleteError}</div>
      )}

      {session.application && (
        <div className="flex items-start gap-3 bg-gold/10 border border-gold/25 rounded-xl px-4 py-3.5 mb-5">
          <Briefcase size={16} className="text-gold-deep flex-shrink-0 mt-0.5" />
          <p className="text-sm text-ink/80">
            This was a real screening interview <strong className="text-ink">{session.application.opportunity.organization}</strong> requested
            for your <strong className="text-ink">&quot;{session.application.opportunity.title}&quot;</strong> application — this report has
            been shared with them.
          </p>
        </div>
      )}

      <div className="bg-white border border-line rounded-2xl p-7 mb-5 text-center">
        <div className={`font-display text-5xl font-bold ${scoreTone(report.overallScore)}`}>{report.overallScore}</div>
        <div className="text-xs text-ink/50 mt-1 uppercase tracking-wide">Overall score</div>
      </div>

      <div className="bg-white border border-line rounded-2xl p-6 mb-5">
        <h3 className="text-base font-semibold text-ink mb-4">Breakdown</h3>
        <div className="space-y-3.5">
          {(Object.keys(report.subScores) as (keyof SubScores)[]).map((key) => (
            <div key={key}>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-ink/60">{SUB_SCORE_LABELS[key]}</span>
                <span className={`font-mono font-semibold ${scoreTone(report.subScores[key])}`}>{report.subScores[key]}</span>
              </div>
              <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                <style nonce={nonce}>{`[data-bar-id="${pageId}-${key}"]{width:${report.subScores[key]}%}`}</style>
                <div data-bar-id={`${pageId}-${key}`} className={`h-full rounded-full ${barTone(report.subScores[key])}`} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-4 mb-5">
        <div className="bg-white border border-line rounded-2xl p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink mb-3">
            <Trophy size={15} className="text-teal" /> Strengths
          </h3>
          <ul className="space-y-2 text-sm text-ink/70">
            {report.strengths.map((s, i) => (
              <li key={i} className="pl-3 border-l-2 border-teal/30">{s}</li>
            ))}
          </ul>
        </div>
        <div className="bg-white border border-line rounded-2xl p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink mb-3">
            <TrendingDown size={15} className="text-coral" /> Areas to improve
          </h3>
          <ul className="space-y-2 text-sm text-ink/70">
            {report.weaknesses.map((w, i) => (
              <li key={i} className="pl-3 border-l-2 border-coral/30">{w}</li>
            ))}
          </ul>
        </div>
      </div>

      {report.exampleBetterAnswers.length > 0 && (
        <div className="bg-white border border-line rounded-2xl p-6 mb-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink mb-4">
            <Lightbulb size={15} className="text-gold" /> Example improved answers
          </h3>
          <div className="space-y-4">
            {report.exampleBetterAnswers.map((ex, i) => (
              <div key={i} className="bg-muted rounded-xl p-4">
                <p className="text-xs font-semibold text-ink/50 uppercase tracking-wide mb-1">{ex.question}</p>
                <p className="text-sm text-ink">{ex.suggestion}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {report.resources.length > 0 && (
        <div className="bg-white border border-line rounded-2xl p-6 mb-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink mb-3">
            <BookOpen size={15} className="text-teal" /> Recommended next steps
          </h3>
          <ul className="flex flex-wrap gap-2">
            {report.resources.map((r, i) => (
              <li key={i} className="text-xs font-medium bg-teal/10 text-teal px-3 py-1.5 rounded-full">{r}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <button
          onClick={() => setShowTranscript((v) => !v)}
          className="w-full flex items-center justify-between px-6 py-4 text-sm font-semibold text-ink"
        >
          Full transcript
          <ChevronDown size={16} className={`text-ink/40 transition-transform ${showTranscript ? "rotate-180" : ""}`} />
        </button>
        {showTranscript && (
          <div className="px-6 pb-6 space-y-4 border-t border-line pt-4">
            {session.turns.map((t) => (
              <div key={t.turnIndex}>
                <p className="text-sm font-semibold text-ink mb-1">{t.questionText}</p>
                <p className="text-sm text-ink/60">{t.answerText ?? <span className="italic text-ink/30">No answer given</span>}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
