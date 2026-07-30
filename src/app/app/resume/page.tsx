"use client";
import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UploadCloud, FileText, Sparkles, ArrowRight } from "lucide-react";
import UpgradeModal from "@/components/ui/UpgradeModal";

type ResumeRecord = { id: string; atsScore: number | null; createdAt: string };

function scoreTone(score: number | null) {
  if (score === null) return "text-ink/40";
  if (score >= 80) return "text-teal";
  if (score >= 60) return "text-gold";
  return "text-coral";
}

export default function ResumeStudioPage() {
  const router = useRouter();
  const [resumeText, setResumeText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [limitReached, setLimitReached] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [history, setHistory] = useState<ResumeRecord[]>([]);
  const [uploadedFileName, setUploadedFileName] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [usage, setUsage] = useState<{ used: number; limit: number } | null>(null);

  useEffect(() => {
    fetch("/api/ai/resume")
      .then((res) => (res.ok ? res.json() : { resumes: [] }))
      .then((data) => setHistory(data.resumes ?? []))
      .catch(() => {});
    fetch("/api/usage")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => data && setUsage(data.resume))
      .catch(() => {});
  }, []);

  const uploadFile = useCallback(async (file: File) => {
    setError("");
    setLimitReached(false);
    setExtracting(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/ai/resume/extract", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't read that file.");
      setResumeText(data.text);
      setUploadedFileName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed. Please try again.");
    } finally {
      setExtracting(false);
    }
  }, []);

  function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) uploadFile(file);
    e.target.value = "";
  }

  function handleDrop(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) uploadFile(file);
  }

  async function handleAnalyze() {
    setError("");
    setLimitReached(false);
    if (resumeText.trim().length < 50) {
      setError("Paste at least a few sentences of your resume content, or upload a file above.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/ai/resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeText }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        if (data.limitReached) {
          setLimitReached(true);
          setShowUpgradeModal(true);
        }
        return;
      }
      router.push(`/app/resume/${data.id}`);
    } catch (err) {
      // fetch() itself throwing (not an HTTP error response) means the
      // request never completed — dropped connection, offline, etc. Without
      // this catch, the exception left loading=true forever with no way to
      // retry short of a full page reload.
      setError(err instanceof TypeError ? "Your connection dropped before this could finish — check your signal and try again." : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-3xl">
      <div className="flex items-start justify-between mb-1">
        <div>
          <h2 className="font-display text-2xl text-ink font-semibold">Resume Studio</h2>
          <p className="text-ink/65 text-sm mt-1">
            Upload or paste your resume — AI scores it and flags exactly what to fix.
          </p>
          <Link href="/app/resume/build" className="inline-flex items-center gap-1.5 text-teal font-semibold text-sm mt-2">
            Don&apos;t have a resume yet? Build one from scratch →
          </Link>
        </div>
        {usage && (
          <span className="font-mono text-xs text-ink/50 bg-muted px-3 py-1.5 rounded-full whitespace-nowrap">
            {usage.used}/{usage.limit} today
          </span>
        )}
      </div>

      <div className="bg-white border border-line rounded-2xl p-7 mt-6 mb-8 shadow-sm">
        <label
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center gap-2 border-2 border-dashed rounded-xl p-10 text-center mb-5 cursor-pointer transition-colors ${
            isDragging ? "border-gold bg-gold/5" : "border-line-2 hover:border-ink/30"
          }`}
        >
          <input type="file" accept=".pdf,.docx,.txt" onChange={handleFileInput} className="hidden" />
          {extracting ? (
            <>
              <div className="w-6 h-6 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
              <p className="text-sm text-ink/50 mt-1">Reading your file...</p>
            </>
          ) : uploadedFileName ? (
            <>
              <FileText size={28} className="text-teal" />
              <p className="text-sm font-medium text-ink mt-1">{uploadedFileName}</p>
              <p className="text-xs text-ink/40">Text loaded below — review or edit it before analyzing</p>
            </>
          ) : (
            <>
              <UploadCloud size={28} className={isDragging ? "text-gold" : "text-ink/30"} />
              <p className="text-sm font-medium text-ink mt-1">
                {isDragging ? "Drop it here" : "Drag & drop your resume, or click to browse"}
              </p>
              <p className="text-xs text-ink/40">PDF, DOCX, or TXT — 5MB max</p>
            </>
          )}
        </label>

        <div className="flex items-center gap-3 mb-4">
          <div className="flex-1 h-px bg-line" />
          <span className="text-xs text-ink/30 font-mono">OR PASTE TEXT</span>
          <div className="flex-1 h-px bg-line" />
        </div>

        <textarea
          value={resumeText}
          onChange={(e) => setResumeText(e.target.value)}
          placeholder="Paste your resume content here..."
          className="w-full border-[1.5px] border-line-2 rounded-xl p-4 text-sm min-h-[180px] focus:outline-none focus:border-ink/40"
        />

        {error && (
          <div className={`text-sm mt-3 rounded-lg px-3.5 py-2.5 ${limitReached ? "bg-gold/10 text-ink border border-gold/30" : "text-coral bg-coral/10 border border-coral/30"}`}>
            {error}
            {limitReached && (
              <Link href="/app/upgrade" className="ml-2 font-semibold text-teal inline-flex items-center gap-1">
                Upgrade <ArrowRight size={13} />
              </Link>
            )}
          </div>
        )}

        <button
          onClick={handleAnalyze}
          disabled={loading}
          className="mt-5 w-full sm:w-auto flex items-center justify-center gap-2 bg-gold text-ink font-semibold text-sm px-7 py-3 rounded-xl disabled:opacity-60"
        >
          <Sparkles size={16} />
          {loading ? "Analyzing..." : "Analyze with AI"}
        </button>
      </div>

      {history.length > 0 && (
        <>
          <h3 className="text-base font-semibold text-ink mb-3">Version history</h3>
          <div className="bg-white border border-line rounded-2xl overflow-hidden">
            {history.map((v, i) => (
              <Link
                key={v.id}
                href={`/app/resume/${v.id}`}
                className={`flex justify-between items-center px-5 py-4 hover:bg-muted/50 transition-colors ${
                  i < history.length - 1 ? "border-b border-line" : ""
                }`}
              >
                <div className="text-xs text-ink/50 font-mono">
                  {new Date(v.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                </div>
                <span className={`font-display font-semibold text-lg ${scoreTone(v.atsScore)}`}>
                  {v.atsScore ?? "—"}
                </span>
              </Link>
            ))}
          </div>
        </>
      )}

      <UpgradeModal
        open={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        reason="You've used today's free Resume Studio analysis. Upgrade for unlimited analyses, cover letters, and AI Coach messages."
      />
    </div>
  );
}
