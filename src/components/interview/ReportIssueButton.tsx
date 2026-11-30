"use client";
import { useState } from "react";
import { LifeBuoy, X, Loader2, CheckCircle2 } from "lucide-react";

// The candidate's only way to say something is wrong while it's happening.
//
// Before this, a candidate whose camera died or whose question never played
// had two options: email a stranger and wait, or abandon the interview. Both
// end as "candidate didn't finish" with no explanation, and the integrity
// report then reads that abandonment as a signal about the candidate — which
// is exactly backwards when the cause was our own TTS falling over.
//
// Deliberately NOT a modal that blocks the interview, and deliberately does
// not pause anything: a candidate who is mid-answer must be able to report a
// problem and carry on. It sends and closes.
const CATEGORIES: { value: string; label: string }[] = [
  { value: "QUESTION_NOT_PLAYING", label: "I can't hear the question" },
  { value: "AUDIO", label: "My microphone isn't working" },
  { value: "VIDEO", label: "My camera isn't working" },
  { value: "UPLOAD_FAILED", label: "My answer wouldn't send" },
  { value: "FROZE", label: "The page froze or reloaded" },
  { value: "OTHER", label: "Something else" },
];

export default function ReportIssueButton({
  sessionId,
  turnIndex,
}: {
  sessionId: string;
  turnIndex?: number;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (!category || sending) return;
    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/interviews/${sessionId}/report-issue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, message, turnIndex }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't send that.");
      setSent(true);
      setOpen(false);
      setCategory("");
      setMessage("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send that.");
    } finally {
      setSending(false);
    }
  };

  // Stays visible after sending rather than disappearing: a second, different
  // problem is exactly the case where someone needs it again.
  if (sent && !open) {
    return (
      <button
        onClick={() => {
          setSent(false);
          setOpen(true);
        }}
        className="flex items-center gap-1.5 text-xs text-sage hover:text-sage/80 transition-colors"
      >
        <CheckCircle2 size={13} /> Problem reported — report another
      </button>
    );
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 text-xs text-ink/45 hover:text-ink/75 transition-colors"
      >
        <LifeBuoy size={13} /> Something not working?
      </button>
    );
  }

  return (
    <div className="bg-white border border-line rounded-xl p-4 text-left w-full max-w-sm shadow-sm">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <p className="text-sm font-semibold text-ink">Tell us what&apos;s wrong</p>
          {/* Said plainly, because the honest answer to "will someone fix
              this right now?" is no — and a candidate who believes help is
              coming will sit and wait instead of finishing. */}
          <p className="text-xs text-ink/55 mt-0.5 leading-relaxed">
            This goes to the hiring team along with your interview, so a problem on our side
            doesn&apos;t count against you. Carry on if you can.
          </p>
        </div>
        <button onClick={() => setOpen(false)} className="text-ink/35 hover:text-ink/70 shrink-0">
          <X size={15} />
        </button>
      </div>

      <div className="space-y-1.5 mb-3">
        {CATEGORIES.map((c) => (
          <button
            key={c.value}
            onClick={() => setCategory(c.value)}
            className={`w-full text-left text-xs px-3 py-2 rounded-lg border transition-colors ${
              category === c.value
                ? "border-gold bg-gold/10 text-ink font-semibold"
                : "border-line text-ink/70 hover:border-ink/25"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        maxLength={2000}
        rows={2}
        placeholder="Anything else we should know? (optional)"
        className="w-full text-xs border border-line rounded-lg px-3 py-2 text-ink placeholder:text-ink/35 resize-none focus:outline-none focus:border-ink/25"
      />

      {error && <p className="text-xs text-coral mt-2">{error}</p>}

      <button
        onClick={submit}
        disabled={!category || sending}
        className="w-full mt-3 flex items-center justify-center gap-2 bg-ink text-white text-xs font-semibold px-4 py-2.5 rounded-lg disabled:opacity-40"
      >
        {sending ? <Loader2 size={13} className="animate-spin" /> : null}
        {sending ? "Sending..." : "Send report"}
      </button>
    </div>
  );
}
