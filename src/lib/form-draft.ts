/**
 * localStorage-backed draft persistence for long forms — so a session expiry
 * (or any other mid-edit interruption) never costs someone their typed work.
 * Generic on purpose: any client form component can call these three
 * functions with its own key/shape, not just the opportunity form.
 *
 * `resume: true` is reserved for the specific case of "we're about to bounce
 * you to a login page because the submit itself came back 401/403" — it's
 * what tells the form, once restored, to automatically retry the submit
 * instead of just refilling the fields and waiting for another click.
 * Routine autosaves should always pass resume: false (the default).
 */

const DRAFT_PREFIX = "nlh_draft_";
// Long enough to survive "closed the laptop, logged back in the next
// morning," short enough that a draft from a genuinely abandoned session
// doesn't resurface days later and confuse whoever opens the form next.
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export type FormDraft<T> = {
  data: T;
  savedAt: number;
  resume: boolean;
};

export function saveDraft<T>(key: string, data: T, opts: { resume?: boolean } = {}): void {
  try {
    const draft: FormDraft<T> = { data, savedAt: Date.now(), resume: !!opts.resume };
    localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify(draft));
  } catch {
    // Private browsing / storage quota / disabled storage — losing an
    // autosave isn't worth crashing the form over.
  }
}

export function loadDraft<T>(key: string): FormDraft<T> | null {
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + key);
    if (!raw) return null;
    const draft = JSON.parse(raw) as FormDraft<T>;
    if (Date.now() - draft.savedAt > DRAFT_TTL_MS) {
      localStorage.removeItem(DRAFT_PREFIX + key);
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

export function clearDraft(key: string): void {
  try {
    localStorage.removeItem(DRAFT_PREFIX + key);
  } catch {
    // no-op — nothing to clean up if storage isn't available
  }
}
