import crypto from "crypto";
import { prisma } from "@/lib/prisma";

// Invite + no-account-candidate session handling for company-referred AI
// interviews (see InterviewInvite / ExternalCandidate / CandidateSession in
// schema.prisma).
//
// Why this exists at all: the first real customer for AI Interview recruits
// candidates on LinkedIn and wants to use this platform for the interview
// step ONLY. Those candidates have no User row, so none of the existing
// auth surface applies to them — NextAuth, the device-trust flow, premium
// gating, and `proxy.ts`'s /app/* rules are all keyed to a User. Rather
// than half-provision accounts for people who never signed up, a candidate
// authenticates against one invite, gets an opaque cookie scoped to that
// one interview, and can reach nothing else in the app.
//
// Deliberately framework-free (no next/headers import) so the cookie name
// and crypto helpers can be unit-tested under plain Node like the rest of
// src/lib/__tests__ — the route handlers do the actual cookie reading and
// writing.

export const CANDIDATE_SESSION_COOKIE = "nlh_candidate_sid";

// Long enough that the interview can't expire out from under someone who
// steps away mid-session, short enough that a shared/forwarded cookie
// stops working the same day.
const CANDIDATE_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

// How long the candidate has to actually sit the interview after the
// company sends it. 48 hours, stated explicitly in the invite email, so the
// deadline the candidate is told and the one enforced here must stay in
// sync — if this changes, change the email copy too.
//
// Short by design: it creates urgency and keeps a pipeline moving. The
// trade-off is real though — someone invited on a Friday evening can
// genuinely miss it — so the recruiter's Resend button issues a fresh code
// AND a fresh 48 hours, which is the intended recovery path rather than a
// workaround.
const INVITE_TTL_MS = 48 * 60 * 60 * 1000;

// A leaked/forwarded link still needs the 6-digit code, which is a 1e6
// space — small enough to brute-force over many requests, so the invite
// locks itself rather than relying only on IP rate limiting (which a
// determined caller can spread across addresses).
export const MAX_CODE_ATTEMPTS = 8;

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

/** The unguessable path segment in the emailed link. */
export function generateInviteToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * The 6-digit code typed on arrival. `randomInt` rather than
 * Math.random/modulo-of-randomBytes: it's drawn from the CSPRNG and is
 * uniform over the range, with no modulo bias — the same generator
 * device-trust.ts uses for its login codes.
 */
export function generateInviteCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashInviteCode(code: string): string {
  return sha256(code.trim());
}

/**
 * Constant-time compare of a submitted code against the stored hash.
 * A plain `===` on the hex digests leaks, through response timing, how many
 * leading characters matched — not practically exploitable over the public
 * internet, but this is a one-line cost to remove the question entirely,
 * and the same reason the credentials path uses bcrypt's own comparator.
 */
export function verifyInviteCode(submitted: string, codeHash: string): boolean {
  const submittedHash = hashInviteCode(submitted);
  const a = Buffer.from(submittedHash, "hex");
  const b = Buffer.from(codeHash, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function inviteExpiryFromNow(now: Date = new Date()): Date {
  return new Date(now.getTime() + INVITE_TTL_MS);
}

/**
 * Normalizes a candidate email the same way everywhere, because
 * ExternalCandidate.email is unique: without this, "Ada@X.com" and
 * "ada@x.com" become two candidates and the second company's invite
 * silently starts a fresh interview history for the same person.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export type InviteStatus = "PENDING" | "STARTED" | "COMPLETED" | "EXPIRED" | "REVOKED";

/**
 * Whether an invite can still be used to sit (or resume) its interview.
 * Expiry is evaluated against the clock here rather than trusting the
 * stored status string, because nothing sweeps PENDING rows into EXPIRED on
 * a schedule — there's no cron slot free for it (Vercel Hobby caps the
 * project at 2, both taken; see CLAUDE.md), so "expired" has to be a
 * computed property, not a stored one.
 */
export function isInviteUsable(invite: { status: string; expiresAt: Date }, now: Date = new Date()): boolean {
  if (invite.status === "REVOKED" || invite.status === "COMPLETED") return false;
  return invite.expiresAt.getTime() > now.getTime();
}

/**
 * Creates the candidate's server-side session and returns the RAW cookie
 * value — only the hash is persisted, so a database dump can't be replayed
 * as a live session. The caller sets the cookie; this module never touches
 * next/headers (see the file header).
 */
export async function createCandidateSession(
  externalCandidateId: string,
  inviteId: string
): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + CANDIDATE_SESSION_TTL_MS);

  await prisma.candidateSession.create({
    data: { tokenHash: sha256(token), externalCandidateId, inviteId, expiresAt },
  });

  return { token, expiresAt };
}

export type CandidateActor = {
  candidateSessionId: string;
  externalCandidateId: string;
  inviteId: string;
};

/**
 * Resolves a raw cookie value to the candidate it belongs to, or null if
 * the cookie is absent, unknown, or expired. Expired rows are deleted on
 * encounter rather than by a scheduled sweep — same no-free-cron-slot
 * reasoning as isInviteUsable above.
 */
export async function resolveCandidateSession(rawToken: string | undefined): Promise<CandidateActor | null> {
  if (!rawToken) return null;

  const row = await prisma.candidateSession.findUnique({ where: { tokenHash: sha256(rawToken) } });
  if (!row) return null;

  if (row.expiresAt.getTime() <= Date.now()) {
    await prisma.candidateSession.delete({ where: { id: row.id } }).catch(() => {});
    return null;
  }

  return {
    candidateSessionId: row.id,
    externalCandidateId: row.externalCandidateId,
    inviteId: row.inviteId,
  };
}
