/**
 * Shows enough of an address for its owner to recognise it, and not enough
 * for anyone else to learn it.
 *
 * Used on the two candidate-facing entry screens (interview invite, and the
 * assessment identity check) where an unauthenticated caller holding a token
 * is asked to confirm who they are. Both need the SAME masking, which is why
 * this is a module rather than a private helper in one route: the interview
 * version rendered a hint, and the assessment check needed an identical one
 * to tell a forwarded link apart from the real recipient without ever
 * printing the address back.
 *
 * Deliberately keeps the domain in clear. The domain is what tells a
 * candidate "this was sent to my work address, not my personal one", which
 * is the actual confusion, and it is not the secret — the local part is.
 */
export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "•••";
  const head = local.slice(0, 2);
  return `${head}${"•".repeat(Math.max(2, local.length - 2))}@${domain}`;
}
