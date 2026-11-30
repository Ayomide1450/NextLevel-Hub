"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import ApplyConfirmationModal, { type PendingApplyConfirmation } from "@/components/ui/ApplyConfirmationModal";
import {
  readPendingExternalApply,
  clearPendingExternalApply,
  readLaterSkips,
  bumpLaterSkips,
  resetLaterSkips,
  MAX_LATER_SKIPS,
} from "@/lib/external-apply-prompt";

const REFOCUS_PROMPT_DELAY_MS = 1500;
const MOUNT_PROMPT_DELAY_MS = 800;

// Mounts once in the /app layout. Two ways the "Did you apply?" question
// fires (per the design: both triggers):
//
//  1. Return-to-tab: external applies open via window.open, so the tab the
//     user left regains focus when they come back. The sessionStorage
//     marker distinguishes "returned from an apply page" from a random
//     refocus; the modal waits 1.5s so they're settled, not ambushed.
//  2. Next page load: the DB has Application.externalApplyClickedAt, so
//     even a closed-and-reopened browser (marker gone) still asks — this
//     is what makes the question survive coming back tomorrow.
//
// After MAX_LATER_SKIPS "Remind me later" clicks the modal stops
// auto-popping and this degrades to a static badge, so a user who keeps
// declining is nudged but never trapped in a loop.
export default function ApplyConfirmationTrigger() {
  const [pending, setPending] = useState<PendingApplyConfirmation[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const fetching = useRef(false);
  const promptTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadPending = useCallback(async (): Promise<PendingApplyConfirmation[]> => {
    if (fetching.current) return [];
    fetching.current = true;
    try {
      const res = await fetch("/api/applications/pending-apply-confirmations");
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    } finally {
      fetching.current = false;
    }
  }, []);

  const schedulePrompt = useCallback(
    (delayMs: number) => {
      if (promptTimer.current) clearTimeout(promptTimer.current);
      promptTimer.current = setTimeout(async () => {
        const rows = await loadPending();
        if (rows.length === 0) return;
        setPending(rows);
        // Suppressed (kept clicking "later"): keep the list fresh for the
        // badge, but don't pop the modal again — the badge is the nudge now.
        if (readLaterSkips() < MAX_LATER_SKIPS) setModalOpen(true);
      }, delayMs);
    },
    [loadPending]
  );

  // Trigger 2 — next visit / any /app page load. Loads pending EVEN WHEN
  // prompt-suppressed, otherwise the badge below would have nothing to
  // key off and would render forever.
  useEffect(() => {
    schedulePrompt(MOUNT_PROMPT_DELAY_MS);
    return () => {
      if (promptTimer.current) clearTimeout(promptTimer.current);
    };
  }, [schedulePrompt]);

  // Trigger 1 — tab regains focus after an external departure.
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState !== "visible") return;
      if (readPendingExternalApply()) {
        clearPendingExternalApply();
        schedulePrompt(REFOCUS_PROMPT_DELAY_MS);
      }
    }
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [schedulePrompt]);

  const handleAnswered = useCallback((clearedId: string) => {
    resetLaterSkips();
    setPending((prev) => {
      const next = prev.filter((p) => p.id !== clearedId);
      if (next.length === 0) setModalOpen(false);
      return next;
    });
  }, []);

  const handleLater = useCallback(() => {
    bumpLaterSkips();
    setModalOpen(false);
  }, []);

  const suppressPrompt = readLaterSkips() >= MAX_LATER_SKIPS;

  return (
    <>
      {modalOpen && pending.length > 0 && (
        <ApplyConfirmationModal pending={pending} onClose={handleLater} onAnswered={handleAnswered} />
      )}
      {!modalOpen && suppressPrompt && pending.length > 0 && (
        <Link
          href="/app/applications"
          className="fixed bottom-24 right-4 z-40 flex items-center gap-2 bg-ink text-white text-[13px] font-semibold px-4 py-2.5 rounded-full shadow-xl hover:bg-ink/90 transition-colors"
        >
          <ClipboardCheck size={15} className="text-gold" />
          Confirm your applications
        </Link>
      )}
    </>
  );
}
