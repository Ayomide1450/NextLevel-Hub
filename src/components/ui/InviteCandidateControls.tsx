"use client";
import { useState } from "react";
import { Send } from "lucide-react";

type CandidateLike = { userId: string };
type Opportunity = { id: string; title: string };

// Shared between the candidate search page and the talent pool page — same
// "invite this discovered candidate to apply" action, same one-shot
// CandidateInvite backing it, just reached from two different browsing
// surfaces.
export default function InviteCandidateControls({ candidate, opportunities }: { candidate: CandidateLike; opportunities: Opportunity[] }) {
  const [open, setOpen] = useState(false);
  const [opportunityId, setOpportunityId] = useState(opportunities[0]?.id ?? "");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<"sent" | "error" | "">("");

  async function sendInvite() {
    if (!opportunityId) return;
    setSending(true);
    setResult("");
    try {
      const res = await fetch("/api/recruiter/candidates/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateUserId: candidate.userId, opportunityId, message: message.trim() || undefined }),
      });
      setResult(res.ok ? "sent" : "error");
    } catch {
      setResult("error");
    } finally {
      setSending(false);
    }
  }

  if (opportunities.length === 0) {
    return <p className="text-xs text-ink/40">Post an internal listing first to invite candidates.</p>;
  }

  if (result === "sent") {
    return <p className="text-xs font-semibold text-teal">Invite sent ✓</p>;
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 text-xs font-semibold text-teal hover:text-teal-light"
      >
        <Send size={13} /> Invite to apply
      </button>
    );
  }

  return (
    <div className="bg-muted rounded-xl p-3.5 space-y-2.5">
      <select
        value={opportunityId}
        onChange={(e) => setOpportunityId(e.target.value)}
        className="w-full border border-line-2 rounded-lg px-2.5 py-1.5 text-xs bg-white"
      >
        {opportunities.map((o) => (
          <option key={o.id} value={o.id}>{o.title}</option>
        ))}
      </select>
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="Optional note — why you think they'd be a good fit"
        className="w-full border border-line-2 rounded-lg px-3 py-2 text-xs bg-white min-h-[60px]"
      />
      {result === "error" && <p className="text-xs text-coral">Couldn&apos;t send that invite — please try again.</p>}
      <div className="flex gap-2">
        <button
          onClick={sendInvite}
          disabled={sending}
          className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
        >
          {sending ? "Sending..." : "Send invite"}
        </button>
        <button onClick={() => setOpen(false)} className="text-xs text-ink/50">Cancel</button>
      </div>
    </div>
  );
}
