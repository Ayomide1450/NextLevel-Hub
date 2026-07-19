"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileWarning } from "lucide-react";

export default function ApplyForm({ opportunityId, hasResume, alreadyApplied }: { opportunityId: string; hasResume: boolean; alreadyApplied: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(alreadyApplied);
  const [error, setError] = useState("");

  async function handleSubmit() {
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/opportunities/${opportunityId}/apply-internal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note }),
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

  if (done) {
    return (
      <div className="bg-teal/10 border border-teal/30 rounded-2xl p-6 text-center">
        <p className="text-sm text-ink mb-3">Your application has been submitted — the recruiter can now review it.</p>
        <Link href="/app/dashboard" className="text-teal font-semibold text-sm">Go to your dashboard →</Link>
      </div>
    );
  }

  if (!hasResume) {
    return (
      <div className="bg-gold/10 border border-gold/30 rounded-2xl p-6">
        <div className="flex items-center gap-2 text-ink font-semibold text-sm mb-2">
          <FileWarning size={16} /> Add a resume first
        </div>
        <p className="text-sm text-ink/60 mb-3">Recruiters reviewing internal applications expect a resume on file.</p>
        <Link href="/app/settings" className="text-teal font-semibold text-sm">Go to Settings to upload one →</Link>
      </div>
    );
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-6">
      {error && <p className="text-xs text-coral mb-3">{error}</p>}
      <label className="text-xs font-semibold text-ink/70 mb-1.5 block">A note for the recruiter (optional)</label>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Anything you'd like to add — why you're a fit, availability, etc."
        className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm min-h-[120px] mb-4"
      />
      <p className="text-xs text-ink/40 mb-4">Your saved resume and profile will be shared with the recruiter automatically.</p>
      <button onClick={handleSubmit} disabled={submitting} className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl disabled:opacity-60">
        {submitting ? "Submitting..." : "Submit application"}
      </button>
    </div>
  );
}
