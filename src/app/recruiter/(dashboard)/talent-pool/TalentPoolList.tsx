"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import InviteControls from "@/components/ui/InviteCandidateControls";

type Candidate = {
  userId: string;
  name: string | null;
  email: string;
  skills: string[];
  education: string | null;
  country: string | null;
  careerInterests: string[];
  discoverable: boolean;
  note: string | null;
  savedAt: string;
};

type Opportunity = { id: string; title: string };

export default function TalentPoolList({ candidates, opportunities }: { candidates: Candidate[]; opportunities: Opportunity[] }) {
  const router = useRouter();
  const [removingId, setRemovingId] = useState<string | null>(null);

  async function handleRemove(candidateUserId: string) {
    setRemovingId(candidateUserId);
    try {
      await fetch(`/api/recruiter/talent-pool/${candidateUserId}`, { method: "DELETE" });
      router.refresh();
    } finally {
      setRemovingId(null);
    }
  }

  if (candidates.length === 0) {
    return (
      <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">
        No one saved yet — find candidates in Search Candidates and save the ones worth keeping in mind.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {candidates.map((c) => (
        <div key={c.userId} className="bg-white border border-line rounded-2xl p-5">
          <div className="flex justify-between items-start gap-3 mb-2">
            <div>
              <div className="text-sm font-semibold text-ink">{c.name || "Candidate"}</div>
              <div className="text-xs text-ink/50">{[c.education, c.country].filter(Boolean).join(" · ")}</div>
              {!c.discoverable && (
                <p className="text-[11px] text-gold-deep mt-1">No longer discoverable — they may have opted out since you saved them.</p>
              )}
            </div>
            <div className="flex flex-col items-end gap-2">
              <button
                onClick={() => handleRemove(c.userId)}
                disabled={removingId === c.userId}
                className="flex items-center gap-1 text-[11px] font-semibold text-ink/40 hover:text-coral disabled:opacity-50"
              >
                <X size={11} /> Remove
              </button>
              <InviteControls candidate={c} opportunities={opportunities} />
            </div>
          </div>
          {c.skills.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {c.skills.slice(0, 10).map((s) => (
                <span key={s} className="font-mono text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-teal/10 text-teal">{s}</span>
              ))}
            </div>
          )}
          {c.careerInterests.length > 0 && (
            <p className="text-xs text-ink/40">Interested in: {c.careerInterests.join(", ")}</p>
          )}
        </div>
      ))}
    </div>
  );
}
