import { resolveMx } from "dns/promises";

/**
 * Checks whether an email's domain actually has mail servers configured
 * (MX records) — catches obviously fake/non-existent domains (like a
 * random-looking domain that was never registered for email) before we
 * waste a send attempt on something guaranteed to bounce. Uses Node's
 * built-in dns module — no new dependency, no external API, genuinely free.
 *
 * This is NOT a full email-verification service (it can't tell you the
 * specific mailbox exists) — it only confirms the domain itself is capable
 * of receiving mail at all, which is enough to filter out the common case
 * of typos or made-up domains.
 */
export async function hasValidMxRecord(email: string): Promise<boolean> {
  const domain = email.split("@")[1];
  if (!domain) return false;

  try {
    const records = await resolveMx(domain);
    return records.length > 0;
  } catch {
    // NXDOMAIN, timeout, or any DNS failure — treat as invalid rather than
    // risk blocking a real submission over a transient DNS hiccup being
    // mistaken for "doesn't exist." Callers should fail open on uncertainty
    // for anything user-facing, but here the fallback (still saving the
    // message, just skipping the confirmation email) is low-stakes either way.
    return false;
  }
}
