// Shared source of truth for the cookie-consent choice — previously
// CookieConsent.tsx wrote to localStorage and nothing else ever read it
// back, so accepting/dismissing the banner had zero actual effect: PostHog
// analytics and session replay both ran unconditionally on every visit
// regardless of the choice shown, directly contradicting the banner's own
// "no tracking cookies" claim. This file is what makes the choice real.
export const CONSENT_STORAGE_KEY = "nlh_cookie_consent";
export const CONSENT_CHANGED_EVENT = "nlh-cookie-consent-changed";

export type ConsentValue = "accepted" | "rejected" | null;

export function getStoredConsent(): ConsentValue {
  if (typeof window === "undefined") return null;
  const value = localStorage.getItem(CONSENT_STORAGE_KEY);
  return value === "accepted" || value === "rejected" ? value : null;
}

// localStorage changes don't fire a "storage" event in the SAME tab that
// made the change (only in OTHER tabs) — this custom event is what lets
// PostHog/session-replay react immediately when the user makes a choice,
// without requiring a page reload.
export function setStoredConsent(value: "accepted" | "rejected"): void {
  localStorage.setItem(CONSENT_STORAGE_KEY, value);
  window.dispatchEvent(new CustomEvent(CONSENT_CHANGED_EVENT, { detail: value }));
}
