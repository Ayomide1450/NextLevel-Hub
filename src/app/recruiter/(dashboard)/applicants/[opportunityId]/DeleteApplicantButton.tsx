"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";

// Removes an applicant entirely — the only hard delete on the recruiter
// surface.
//
// Guarded by a typed confirmation rather than a window.confirm. Everything
// else on this card is reversible, so a single misplaced click here would be
// the one action on the page that cannot be undone, and "are you sure?" is
// answered yes by reflex. Typing the name forces the recruiter to look at
// WHICH candidate they are about to erase, which is the mistake actually
// worth preventing.
//
// The dialog states what goes, in full. A recruiter cannot consent to
// deleting an interview recording they did not know existed.

export default function DeleteApplicantButton({
  applicationId,
  candidateName,
}: {
  applicationId: string;
  candidateName: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const confirmed = typed.trim().toLowerCase() === candidateName.trim().toLowerCase();

  async function handleDelete() {
    if (!confirmed) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/recruiter/applications/${applicationId}/delete`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't delete that applicant.");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 text-[11px] font-semibold text-ink/40 hover:text-coral"
      >
        <Trash2 size={12} /> Delete applicant
      </button>
    );
  }

  return (
    <div className="bg-coral/5 border border-coral/30 rounded-xl p-3.5">
      <p className="text-[11px] font-semibold text-coral mb-1.5">
        Delete {candidateName} completely?
      </p>
      {/* Spelled out because the recruiter is consenting to the removal of
          things they may not know are attached — an interview recording in
          particular. */}
      <p className="text-[10.5px] text-ink/60 mb-2.5">
        This removes their application, screening answers, messages, uploaded documents, any AI
        interview and its recording, and any assessment. It cannot be undone, and it is not the same
        as rejecting them.
      </p>
      <label htmlFor={`delete-confirm-${applicationId}`} className="text-[10.5px] text-ink/60 mb-1 block">
        Type <span className="font-semibold text-ink">{candidateName}</span> to confirm
      </label>
      <input
        id={`delete-confirm-${applicationId}`}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        autoComplete="off"
        className="w-full border-[1.5px] border-line-2 rounded-lg px-2.5 py-1.5 text-xs mb-2.5"
      />
      {error && <p className="text-[11px] text-coral mb-2">{error}</p>}
      <div className="flex items-center gap-2">
        <button
          onClick={handleDelete}
          disabled={!confirmed || busy}
          className="bg-coral text-white rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
        >
          {busy ? "Deleting…" : "Delete permanently"}
        </button>
        <button
          onClick={() => {
            setOpen(false);
            setTyped("");
            setError("");
          }}
          className="text-xs text-ink/50 hover:text-ink"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
