/**
 * True only for http(s) URLs — rejects `javascript:`, `data:`, and any other
 * scheme that would execute rather than navigate if rendered as a raw
 * href/src. Use this on any externally-submitted URL (recruiter company
 * links, apply URLs) before it's ever stored or rendered as a clickable
 * link — otherwise a crafted `javascript:` value survives storage and runs
 * in whoever's browser clicks it later (often an admin, during review).
 */
export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
