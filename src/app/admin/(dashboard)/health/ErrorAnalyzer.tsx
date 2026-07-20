"use client";
import { useState } from "react";
import { Sparkles } from "lucide-react";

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
      if (!res.ok) throw new Error(data.error || "Analysis failed.");
      setAnalysis(data.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analysis failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-6 mb-8">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-ink">AI Analysis</h2>
        <button
          onClick={handleAnalyze}
          disabled={loading}
          className="flex items-center gap-1.5 bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
        >
          <Sparkles size={13} />
          {loading ? "Analyzing..." : "Analyze unresolved (last 7 days)"}
        </button>
      </div>
      {error && <p className="text-coral text-sm">{error}</p>}
      {analysis && <p className="text-sm text-ink whitespace-pre-wrap leading-relaxed">{analysis}</p>}
      {!analysis && !error && !loading && (
        <p className="text-sm text-ink/40">Groups recurring errors and suggests likely causes and next steps.</p>
      )}
    </div>
  );
}
