"use client";
import { useState } from "react";
import { Flag } from "lucide-react";

const REASONS = [
  { value: "asked_for_money", label: "Asked me for money" },
  { value: "fake_listing", label: "Looks like a fake listing" },
  { value: "suspicious_recruiter", label: "Suspicious recruiter behavior" },
  { value: "other", label: "Something else" },
];

export default function ReportOpportunityButton({ opportunityId }: { opportunityId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit() {
    if (!reason) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/opportunities/${opportunityId}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason, details }),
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

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 text-xs text-ink/40 hover:text-coral font-medium">
        <Flag size={12} /> Report this listing
      </button>
    );
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-5 max-w-sm">
      {done ? (
        <p className="text-sm text-teal">Thanks — our team will review this shortly.</p>
      ) : (
        <>
          <h4 className="text-sm font-semibold text-ink mb-3">Report this listing</h4>
          {error && <p className="text-xs text-coral mb-2">{error}</p>}
          <div className="space-y-2 mb-3">
            {REASONS.map((r) => (
              <label key={r.value} className="flex items-center gap-2 text-sm text-ink/70">
                <input type="radio" name="reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} />
                {r.label}
              </label>
            ))}
          </div>
          <textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Any details that would help us review this (optional)"
            className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm min-h-[70px] mb-3"
          />
          <div className="flex gap-2">
            <button onClick={handleSubmit} disabled={!reason || submitting} className="bg-coral text-white text-xs font-semibold px-4 py-2 rounded-lg disabled:opacity-50">
              {submitting ? "Submitting..." : "Submit report"}
            </button>
            <button onClick={() => setOpen(false)} className="text-xs text-ink/50 font-semibold">Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
