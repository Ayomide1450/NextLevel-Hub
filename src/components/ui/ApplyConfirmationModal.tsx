"use client";
import { useEffect, useRef, useState } from "react";
import { X, Send, Clock, MessageCircleQuestion } from "lucide-react";

export type PendingApplyConfirmation = {
  id: string;
  externalApplyClickedAt: string;
  opportunity: { id: string; title: string; organization: string; applyUrl: string | null };
};

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function timeAgo(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/**
 * "Did you apply?" — asked after the user returns from an external apply
 * page. Runs the whole pending queue one at a time; answering Yes/No clears
 * Application.externalApplyClickedAt (so the server-side next-visit trigger
 * stops asking), while "Remind me later" deliberately leaves it set.
 * Escape / backdrop / X all count as "later", never as an answer — the
 * question must stay open in the DB until the user actually picks one.
 */
export default function ApplyConfirmationModal({
  pending,
  onClose,
  onAnswered,
}: {
  pending: PendingApplyConfirmation[];
  onClose: () => void;
  onAnswered: (clearedApplicationId: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  const current = pending[0];

  useEffect(() => {
    if (!current) return;
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    const firstFocusable = dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    firstFocusable?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
      previouslyFocused.current?.focus();
    };
  }, [current, onClose]);

  if (!current) return null;

  async function answer(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/applications/${current.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "Something went wrong");
      }
      onAnswered(current.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="apply-confirm-title"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl w-full max-w-md shadow-2xl"
      >
        <div className="p-6 pb-0">
          <div className="flex items-start justify-between mb-4">
            <div className="flex items-center gap-2 text-teal">
              <MessageCircleQuestion size={18} />
              <span className="font-mono text-xs uppercase tracking-wide font-semibold">Application check-in</span>
            </div>
            <button onClick={onClose} aria-label="Close" className="text-ink/40 hover:text-ink -mt-1 -mr-1 p-1">
              <X size={18} />
            </button>
          </div>

          <h3 id="apply-confirm-title" className="font-display text-xl text-ink font-semibold mb-1.5">
            Did you apply?
          </h3>
          <p className="text-ink/65 text-sm mb-1.5">
            You visited the official site for{" "}
            <span className="font-semibold text-ink">{current.opportunity.title}</span>
            {current.opportunity.organization ? ` at ${current.opportunity.organization}` : ""}{" "}
            <span className="text-ink/50">({timeAgo(current.externalApplyClickedAt)})</span>.
          </p>
          <p className="text-ink/50 text-[13px] mb-5">
            Marking it applied keeps your tracker and deadline reminders accurate.
          </p>

          {error && <p className="text-coral text-[13px] mb-3">{error}</p>}
        </div>

        <div className="px-6 pb-6 space-y-2.5">
          <button
            onClick={() => answer({ status: "APPLIED", clearExternalApplyClickedAt: true })}
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 bg-gold text-ink font-semibold text-sm py-2.5 rounded-lg disabled:opacity-60"
          >
            <Send size={15} />
            {busy ? "Saving..." : "Yes, I applied"}
          </button>
          <button
            onClick={() => answer({ clearExternalApplyClickedAt: true })}
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 border-[1.5px] border-line-2 text-ink font-semibold text-sm py-2.5 rounded-lg disabled:opacity-60"
          >
            Not yet
          </button>
          <button
            onClick={onClose}
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 text-ink/50 text-xs font-semibold py-1.5 hover:text-ink/80 disabled:opacity-60"
          >
            <Clock size={13} />
            Remind me later
          </button>
          {pending.length > 1 && (
            <p className="text-ink/40 text-[11px] text-center pt-1">
              {pending.length - 1} more confirmation{pending.length - 1 === 1 ? "" : "s"} waiting
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
