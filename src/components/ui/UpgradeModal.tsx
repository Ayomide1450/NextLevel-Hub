"use client";
import { useEffect } from "react";
import { X, Sparkles, Check } from "lucide-react";
import PaymentPanel from "@/app/app/upgrade/PaymentPanel";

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
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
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
