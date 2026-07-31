"use client";
import { useEffect, useRef } from "react";
import { X, Sparkles, Check } from "lucide-react";
import PaymentPanel from "@/app/app/upgrade/PaymentPanel";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const FEATURES = [
  "Unlimited AI Coach messages",
  "Unlimited Resume Studio analyses",
  "Unlimited AI cover letter generation",
  "Priority support",
];

/**
 * The actual checkout (PaymentPanel) embedded right here, not just a link to
 * /app/upgrade — the moment someone hits a free-plan limit is the highest-
 * intent moment to convert them, and sending them to a separate page loses
 * whatever they were mid-task on (a pasted resume, a half-written cover
 * letter draft). Closing this modal leaves them exactly where they were.
 */
export default function UpgradeModal({ open, onClose, reason }: { open: boolean; onClose: () => void; reason: string }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    // Move focus into the dialog and remember what had it, so closing (Escape,
    // the close button, or the backdrop) can put focus back where the user
    // was — without this, focus silently stayed on/near whatever was behind
    // the backdrop the whole time the dialog was open.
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
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-modal-title"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl"
      >
        <div className="p-6 pb-0">
          <div className="flex items-start justify-between mb-4">
            <div className="flex items-center gap-2 text-gold">
              <Sparkles size={18} />
              <span className="font-mono text-xs uppercase tracking-wide font-semibold">Premium</span>
            </div>
            <button onClick={onClose} aria-label="Close" className="text-ink/40 hover:text-ink -mt-1 -mr-1 p-1">
              <X size={18} />
            </button>
          </div>
          <h3 id="upgrade-modal-title" className="font-display text-xl text-ink font-semibold mb-1.5">
            You&apos;ve hit today&apos;s free limit
          </h3>
          <p className="text-ink/65 text-sm mb-5">{reason}</p>

          <ul className="space-y-2 mb-5">
            {FEATURES.map((f) => (
              <li key={f} className="flex items-center gap-2.5 text-sm text-ink">
                <Check size={15} className="text-teal shrink-0" />
                {f}
              </li>
            ))}
          </ul>
        </div>

        <div className="px-6 pb-6">
          <PaymentPanel />
          <button onClick={onClose} className="block w-full text-center text-ink/40 text-xs font-semibold mt-4 hover:text-ink/60">
            Maybe later
          </button>
        </div>
      </div>
    </div>
  );
}
