"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileWarning, CheckCircle2 } from "lucide-react";

type Question = { id: string; question: string; required: boolean };

export default function ApplyForm({
  opportunityId,
  hasResume,
  alreadyApplied,
  wasRejected,
  recruiterResponse,
  questions,
}: {
  opportunityId: string;
  hasResume: boolean;
  alreadyApplied: boolean;
  wasRejected: boolean;
  recruiterResponse: string | null;
  questions: Question[];
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(alreadyApplied);
  const [reapplying, setReapplying] = useState(false);
  const [error, setError] = useState("");
  const [resumeReady, setResumeReady] = useState(hasResume);
  const [uploadingResume, setUploadingResume] = useState(false);

  async function handleResumeUpload(file: File) {
    setUploadingResume(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/profile/resume", { method: "POST", body: formData });
      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Resume upload failed.");
        return;
      }
      setResumeReady(true);
    } catch {
      setError("Network error uploading your resume. Please try again.");
    } finally {
      setUploadingResume(false);
    }
  }

  async function handleSubmit() {
    const missing = questions.find((q) => q.required && !answers[q.id]?.trim());
    if (missing) {
      setError(`Please answer: "${missing.question}"`);
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/opportunities/${opportunityId}/apply-internal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note, answers: questions.map((q) => ({ questionId: q.id, answer: answers[q.id] || "" })) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        return;
      }
      setDone(true);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (done && !reapplying) {
    return (
      <div className="bg-gradient-to-br from-teal/10 to-teal/5 border border-teal/30 rounded-2xl p-8 text-center">
        <div className="w-12 h-12 rounded-full bg-teal/15 flex items-center justify-center mx-auto mb-4">
          <CheckCircle2 size={22} className="text-teal" />
        </div>
        <p className="text-[15px] text-ink font-medium mb-1">Application submitted</p>
        <p className="text-sm text-ink/65 mb-4">The recruiter can now review it, along with your resume and answers.</p>
        <Link href="/app/dashboard" className="text-teal font-semibold text-sm">Go to your dashboard →</Link>
      </div>
    );
  }

  if (wasRejected && !reapplying) {
    return (
      <div className="bg-white border border-line rounded-2xl p-6">
        <p className="text-[15px] text-ink font-medium mb-2">This application wasn&apos;t successful this time</p>
        {recruiterResponse ? (
          <div className="bg-muted rounded-xl p-4 mb-4">
            <p className="text-[11px] font-semibold text-ink/50 uppercase tracking-wide mb-1">Message from the recruiter</p>
            <p className="text-sm text-ink/80">{recruiterResponse}</p>
          </div>
        ) : (
          <p className="text-sm text-ink/65 mb-4">The recruiter didn&apos;t leave a specific note with this decision.</p>
        )}
        <button onClick={() => setReapplying(true)} className="text-teal font-semibold text-sm">
          Apply again →
        </button>
      </div>
    );
  }

  if (!resumeReady) {
    return (
      <div className="bg-gold/10 border border-gold/30 rounded-2xl p-6">
        <div className="flex items-center gap-2 text-ink font-semibold text-sm mb-2">
          <FileWarning size={16} /> Add a resume to apply
        </div>
        <p className="text-sm text-ink/65 mb-3">Recruiters reviewing internal applications expect a resume on file.</p>
        {error && <p role="alert" aria-live="polite" className="text-xs text-coral mb-2">{error}</p>}
        <label className="block border-2 border-dashed border-gold/40 rounded-xl p-5 cursor-pointer hover:border-gold/70 transition-colors text-center">
          <span className="text-sm font-semibold text-ink/70">{uploadingResume ? "Uploading..." : "Click to upload your resume — PDF or Word"}</span>
          <input
            type="file"
            accept=".pdf,.doc,.docx"
            className="hidden"
            disabled={uploadingResume}
            onChange={(e) => e.target.files?.[0] && handleResumeUpload(e.target.files[0])}
          />
        </label>
      </div>
    );
  }

  return (
    <div className="bg-white border border-line rounded-2xl overflow-hidden">
      {error && (
        <div className="bg-coral/10 border-b border-coral/20 px-6 py-3">
          <p role="alert" aria-live="polite" className="text-xs text-coral font-medium">{error}</p>
        </div>
      )}

      {questions.length > 0 && (
        <div className="p-6 border-b border-line space-y-5">
          <h3 className="text-sm font-semibold text-ink">Screening questions</h3>
          {questions.map((q, i) => (
            <div key={q.id}>
              <label htmlFor={`apply-question-${q.id}`} className="text-sm text-ink/80 mb-1.5 flex gap-2">
                <span className="font-mono text-xs text-ink/40 mt-0.5">{i + 1}.</span>
                <span>
                  {q.question}
                  {q.required && <span className="text-coral ml-1">*</span>}
                </span>
              </label>
              <textarea
                id={`apply-question-${q.id}`}
                value={answers[q.id] || ""}
                onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm min-h-[70px]"
              />
            </div>
          ))}
        </div>
      )}

      <div className="p-6">
        <label htmlFor="apply-note" className="text-xs font-semibold text-ink/70 mb-1.5 block">A note for the recruiter (optional)</label>
        <textarea
          id="apply-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Anything you'd like to add — why you're a fit, availability, etc."
          className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm min-h-[100px] mb-4"
        />
        <div className="flex items-center justify-between mb-4">
          <p className="text-xs text-ink/40">Your saved resume and profile will be shared with the recruiter automatically.</p>
          <label className="text-xs font-semibold text-teal cursor-pointer whitespace-nowrap ml-3">
            {uploadingResume ? "Uploading..." : "Use a different resume"}
            <input
              type="file"
              accept=".pdf,.doc,.docx"
              className="hidden"
              disabled={uploadingResume}
              onChange={(e) => e.target.files?.[0] && handleResumeUpload(e.target.files[0])}
            />
          </label>
        </div>
        <button onClick={handleSubmit} disabled={submitting} className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl disabled:opacity-60 hover:-translate-y-0.5 transition-all duration-200">
          {submitting ? "Submitting..." : "Submit application"}
        </button>
      </div>
    </div>
  );
}
