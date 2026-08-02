"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function RequestDocumentForm({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit() {
    if (!label.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/recruiter/applications/${applicationId}/document-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: label.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Couldn't request this document.");
        return;
      }
      setLabel("");
      setOpen(false);
      router.refresh();
    } catch {
      setError("Couldn't reach the server — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="text-[11px] font-semibold text-teal">
        + Request a document
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2 w-full">
      <input
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleSubmit(); } }}
        placeholder="e.g. Transcript, Government ID"
        aria-label="Document to request"
        className="flex-1 border border-line-2 rounded-lg px-2.5 py-1.5 text-xs bg-white"
      />
      <button onClick={handleSubmit} disabled={loading || !label.trim()} className="text-[11px] font-semibold text-teal disabled:opacity-40">
        {loading ? "..." : "Request"}
      </button>
      <button onClick={() => setOpen(false)} className="text-[11px] text-ink/40">Cancel</button>
      {error && <p className="text-[11px] text-coral">{error}</p>}
    </div>
  );
}
