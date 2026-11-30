// Client-side handoff between the moment a user leaves for an external
// apply page and the moment they come back. The DB is the source of truth
// (Application.externalApplyClickedAt — survives restarts, other devices);
// this sessionStorage marker exists only so the tab they LEFT can tell
// "returned from an external apply" apart from a random tab refocus and
// fire the prompt ~1.5s after they're back, instead of waiting for their
// next full page load. sessionStorage (not localStorage) is deliberate:
// per-tab, session-scoped — a marker must never outlive the departure it
// describes, and the DB-backed next-visit trigger covers closed tabs.
export const PENDING_EXTERNAL_APPLY_KEY = "nlh_pending_external_apply";

export function markPendingExternalApply(applicationId: string): void {
  try {
    sessionStorage.setItem(PENDING_EXTERNAL_APPLY_KEY, applicationId);
  } catch {
    // Storage unavailable (private mode, quota) — the prompt simply waits
    // for the DB-backed trigger instead. Never block the outbound click.
  }
}

export function readPendingExternalApply(): string | null {
  try {
    return sessionStorage.getItem(PENDING_EXTERNAL_APPLY_KEY);
  } catch {
    return null;
  }
}

export function clearPendingExternalApply(): void {
  try {
    sessionStorage.removeItem(PENDING_EXTERNAL_APPLY_KEY);
  } catch {
    // See markPendingExternalApply — nothing to recover from.
  }
}

// "Remind me later" throttling: localStorage (not sessionStorage) because
// nag-suppression must survive closed tabs — twice-later in one tab then
// reopening in a new tab shouldn't reset the counter. After MAX_LATER_SKIPS
// skips the modal stops auto-popping entirely and the trigger degrades to a
// static badge instead; any real answer (Yes/No) resets the count so the
// next pending apply gets the full prompt treatment again.
const LATER_SKIPS_KEY = "nlh_apply_prompt_later_count";
export const MAX_LATER_SKIPS = 2;

export function readLaterSkips(): number {
  try {
    const n = Number(localStorage.getItem(LATER_SKIPS_KEY));
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

export function bumpLaterSkips(): number {
  const next = Math.min(readLaterSkips() + 1, MAX_LATER_SKIPS);
  try {
    localStorage.setItem(LATER_SKIPS_KEY, String(next));
  } catch {
    // Storage unavailable — worst case the prompt stays aggressive.
  }
  return next;
}

export function resetLaterSkips(): void {
  try {
    localStorage.removeItem(LATER_SKIPS_KEY);
  } catch {
    // See above.
  }
}

export type ExternalApplyOutcome =
  | { outcome: "opened"; alreadyTracked: boolean }
  | { outcome: "unauthorized" }
  | { outcome: "no-url" };

// The one code path for leaving the site to apply externally. Every surface
// that renders an external apply CTA must funnel through here — the sidebar
// OpportunityActions buttons and both detail-page CTAs historically
// diverged (two bare <a> tags tracked nothing at all), which is exactly how
// the "Did you apply?" prompt would silently never arm.
//
// Does, in order: ensure the Application row exists (idempotent POST —
// gives us the id even on repeat visits), bump the public outbound-click
// counter, stamp externalApplyClickedAt so the server-side prompt trigger
// knows, set the tab-local refocus marker, then open the external page.
// All pings are fire-and-forget: a tracking failure must never block the
// user from reaching the application page.
export async function startExternalApply({
  opportunityId,
  applyUrl,
  onUnauthorized,
}: {
  opportunityId: string;
  applyUrl: string | null;
  onUnauthorized: () => void;
}): Promise<ExternalApplyOutcome> {
  const res = await fetch("/api/applications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ opportunityId }),
  });
  if (res.status === 401) {
    onUnauthorized();
    return { outcome: "unauthorized" };
  }

  fetch(`/api/opportunities/${opportunityId}/outbound-click`, { method: "POST" }).catch(() => {});

  const data = (await res.json().catch(() => null)) as { id?: string; alreadyTracked?: boolean } | null;
  if (data?.id) {
    markPendingExternalApply(data.id);
    fetch(`/api/applications/${data.id}/external-click`, { method: "POST" }).catch(() => {});
  }

  if (!applyUrl) return { outcome: "no-url" };
  window.open(applyUrl, "_blank");
  return { outcome: "opened", alreadyTracked: !!data?.alreadyTracked };
}
