import { normalizeEmail } from "@/lib/interview-invite";
import { looksLikeEmail, normalizeSelfRegisteredName } from "@/lib/assessment-public-link";

/**
 * The identity check a candidate passes before an emailed assessment will
 * start.
 *
 * **Why this exists.** The 32-byte token in the URL was the only credential,
 * so anyone holding the link could sit the test: a forwarded email, a shared
 * screen, a colleague "helping out". The recruiter then receives a score with
 * a name on it and no reason to doubt it. Asking for the email the invitation
 * was sent to turns the link into something the intended recipient has to
 * claim, and it is the only check available to us — these candidates have no
 * account and never touch NextAuth.
 *
 * **What it is worth, honestly.** The email is not a secret from somebody who
 * was forwarded the invitation, so this does not make impersonation
 * impossible — it makes it deliberate. That is the same standard as the
 * interview's 6-digit code, and it is the right one: the goal is that nobody
 * sits the wrong test by accident, and that anyone who does so on purpose had
 * to type a claim about who they are. `identityConfirmedName` records that
 * claim, which is a better artefact than a check nobody can see.
 *
 * **Framework-free on purpose** — no Prisma, no Next — so the rule is tested
 * directly rather than through a route. Same arrangement as
 * assessment-timer.ts and admin-roles.ts.
 */

export type IdentityCheckResult =
  | { ok: true; name: string }
  | { ok: false; reason: IdentityRefusal };

export type IdentityRefusal = "NAME_MISSING" | "EMAIL_INVALID" | "EMAIL_MISMATCH";

export function checkCandidateIdentity(args: {
  submittedName: unknown;
  submittedEmail: unknown;
  /** The address the recruiter actually sent the invitation to. */
  invitedEmail: string;
}): IdentityCheckResult {
  const name = normalizeSelfRegisteredName(args.submittedName);
  if (!name) return { ok: false, reason: "NAME_MISSING" };

  if (typeof args.submittedEmail !== "string") {
    return { ok: false, reason: "EMAIL_INVALID" };
  }

  // Normalized BEFORE it is validated, not after. A pasted address arrives
  // with a trailing space or a capitalised first letter often enough that
  // validating the raw string refuses people whose address is perfectly
  // correct — which is the one failure mode this whole screen cannot afford,
  // since the candidate has no way to argue with it.
  const submitted = normalizeEmail(args.submittedEmail);
  if (!looksLikeEmail(submitted)) {
    return { ok: false, reason: "EMAIL_INVALID" };
  }

  // Exact equality after normalizing, and deliberately NOT clever about
  // plus-addressing or Gmail's dots. Treating ada+test@x.com as ada@x.com
  // would let a different address through a check whose entire job is "this
  // is the address we wrote to", and treating them as distinct is also simply
  // correct — they are different mailboxes as far as everything else in this
  // app is concerned.
  if (submitted !== normalizeEmail(args.invitedEmail)) {
    return { ok: false, reason: "EMAIL_MISMATCH" };
  }

  return { ok: true, name };
}

/**
 * The name is required but NEVER matched against the name on the invite.
 *
 * Recruiters type names inconsistently and in bulk — "Ada L.", "ada
 * lovelace", a surname-first paste out of a spreadsheet — so a name
 * comparison would lock legitimate candidates out of a test over a typo
 * somebody else made, with no way for them to fix it and nobody to appeal to.
 * The email is the checkable fact; the name is the candidate's own statement
 * of who sat the test, stored alongside the result.
 */
export const NAME_IS_NOT_MATCHED = true;

/** Candidate-facing copy. Each refusal says what to do next. */
export const IDENTITY_REFUSAL_MESSAGES: Record<IdentityRefusal, string> = {
  NAME_MISSING: "Please enter your full name.",
  EMAIL_INVALID: "Please enter a valid email address.",
  // Says what is wrong without printing the address back: whoever is holding
  // a forwarded link must not learn the recipient's address from the error.
  // The masked hint shown beside the form is what lets the real candidate
  // spot that they used their other address.
  EMAIL_MISMATCH:
    "That email doesn't match the address this assessment was sent to. Please enter the address that received the invitation — if you have more than one, try the other. If you think this is a mistake, reply to the invitation email and the hiring team can help.",
};
