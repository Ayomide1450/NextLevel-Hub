"use client";
import { useState } from "react";
import { Sparkles, Loader2 } from "lucide-react";

// Deliberately a compact, secondary action now — every individual error
// already gets AI root-cause analysis automatically the moment it's logged
// (see src/lib/error-log.ts), so this bulk "summarize everything unresolved
// and group recurring patterns" pass is a deeper, on-demand tool rather
// than the primary way to see AI analysis on this page.
export default function ErrorAnalyzer() {
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState("");
  const [error, setError] = useState("");

  async function handleAnalyze() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/analyze-errors", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't run the analysis — please try again.");
      setAnalysis(data.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't run the analysis — please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mb-3">
      <button
        onClick={handleAnalyze}
        disabled={loading}
        className="flex items-center gap-1.5 text-xs font-semibold text-ink/50 hover:text-ink disabled:opacity-60 shrink-0"
      >
        {loading ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
        {loading ? "Summarizing..." : "Bulk AI summary (7d)"}
      </button>
      {error && <p className="text-coral text-xs mt-2">{error}</p>}
      {analysis && (
        <div className="bg-muted rounded-xl p-4 text-sm text-ink/80 whitespace-pre-wrap leading-relaxed mt-3">
          {analysis}
        </div>
      )}
    </div>
  );
}
