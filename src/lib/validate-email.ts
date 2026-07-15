// A real (if not 100% RFC 5322-complete — nothing short of actually sending
// mail fully validates an email) format check. The previous version only
// verified "not whitespace, not @", which let through junk like
// "qwww...wwwwe,,,@yete.com" — commas and repeated dots aren't valid in a
// real email's local part, and this rejects them explicitly.
const EMAIL_RE =
  /^[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export function isValidEmail(email: string): boolean {
  if (typeof email !== "string" || email.length > 254) return false;
  return EMAIL_RE.test(email.trim());
}

/**
 * Normalizes an email for duplicate-detection purposes — beyond just
 * lowercasing. Gmail (and Google Workspace) ignores dots in the local part
 * entirely and treats anything after a "+" as a tag, so
 * "rom.odejo.p5.2.7@gmail.com", "romodejop527@gmail.com", and
 * "romodejop527+test@gmail.com" all deliver to the exact same inbox. Without
 * this, someone can register unlimited "different" accounts that all land in
 * one real mailbox — confirmed happening in production (see the audit
 * conversation this was added from). Only applied to gmail.com/googlemail.com,
 * since not every provider follows the same rules.
 */
export function normalizeEmailForDuplicateCheck(email: string): string {
  const lower = email.trim().toLowerCase();
  const [local, domain] = lower.split("@");
  if (domain === "gmail.com" || domain === "googlemail.com") {
    const withoutTag = local.split("+")[0];
    const withoutDots = withoutTag.replace(/\./g, "");
    return `${withoutDots}@gmail.com`;
  }
  return lower;
}
