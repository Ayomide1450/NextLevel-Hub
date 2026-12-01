// Whether a shared assessment link is still accepting candidates.
//
// Framework-free so the rule is unit-testable: this is the only thing
// standing between a URL in a public job post and an endpoint that creates
// database rows and sends email. Every condition below is a stop condition
// that does not depend on a recruiter remembering to come back and switch
// something off.

import crypto from "crypto";

/** The unguessable path segment in a shared link. */
export function generatePublicLinkToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export type PublicLinkState = {
  enabled: boolean;
  maxUses: number | null;
  useCount: number;
  expiresAt: Date | null;
  deletedAt?: Date | null;
  template: {
    reviewedAt: Date | null;
    deletedAt: Date | null;
  };
};

/**
 * Four independent ways a link is closed, all checked.
 *
 * The template conditions matter as much as the link's own: a link pointing
 * at an unreviewed template would put AI-generated questions nobody read in
 * front of a stranger, and one pointing at a soft-deleted template would
 * produce assessments against a question set the recruiter believes is gone.
 *
 * Expiry is computed against the clock rather than trusted from a stored
 * status, for the same reason isInviteUsable does it: nothing sweeps these
 * rows on a schedule, because there is no free cron slot to do it with.
 */
export function isPublicLinkOpen(link: PublicLinkState, now: Date = new Date()): boolean {
  if (link.deletedAt) return false;
  if (!link.enabled) return false;
  if (link.expiresAt && link.expiresAt.getTime() <= now.getTime()) return false;
  if (link.maxUses !== null && link.useCount >= link.maxUses) return false;
  if (!link.template.reviewedAt) return false;
  if (link.template.deletedAt) return false;
  return true;
}

/**
 * Deliberately simple shape check, matching looksLikeEmail in the
 * interview-invites route rather than attempting an RFC-complete regex.
 *
 * Email is the identity for an ExternalCandidate (unique column), so a
 * malformed one doesn't merely bounce — it permanently claims a bad row.
 */
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

// Bounds on what a self-registering stranger may type into columns that end
// up in an email subject line and on a recruiter's screen.
export const MAX_SELF_REGISTERED_NAME_CHARS = 80;

/**
 * True for a character that must never survive into a name.
 *
 * A code-point check rather than a control-character regex on purpose: the
 * escape sequences for this range are easy to corrupt in a source edit (and
 * were, once), whereas a numeric comparison says exactly what it means and
 * cannot be silently mangled into a class that matches everything.
 */
function isControlCharacter(char: string): boolean {
  const code = char.charCodeAt(0);
  return code < 0x20 || code === 0x7f;
}

/**
 * Cleans a self-asserted candidate name.
 *
 * Strips control characters and collapses whitespace. The control-character
 * part is the one that matters: this value is rendered into email headers
 * and HTML downstream, and a newline in a name is a header-injection attempt
 * rather than a typo. (`sanitizeHeaderValue` and `escapeHtml` both run
 * downstream too — this is the first of three defences, not the only one.)
 *
 * Returns null when nothing usable is left, so the caller rejects rather
 * than creating a candidate called "".
 */
export function normalizeSelfRegisteredName(value: unknown): string | null {
  if (typeof value !== "string") return null;

  const cleaned = [...value]
    .map((char) => (isControlCharacter(char) ? " " : char))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_SELF_REGISTERED_NAME_CHARS);

  // Two characters is the shortest plausible name. Below that it is a
  // placeholder or a mistake, and a recruiter's list should not fill up
  // with candidates called "x".
  return cleaned.length >= 2 ? cleaned : null;
}
