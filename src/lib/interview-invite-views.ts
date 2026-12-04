/**
 * Which working list a candidate belongs in, on `/recruiter/interview-invites`.
 *
 * The page used to have one working list plus a Deleted tab, and grouped that
 * list by invite status — Completed / In progress / Not started / Expired.
 * Status answers "did they sit the interview", which is the wrong question
 * after they have. Two kinds of row were therefore buried in the same pile:
 * the candidate who finished and is waiting on the company to decide
 * something, and the candidate the company already decided about and is done
 * with. The first needs action today; the second should be out of the way.
 *
 * Three views, decided from `status` + `stage` together:
 *
 * - **AWAITING** — they sat the interview and no final call has been made.
 *   Mid-pipeline stages count (Shortlisted, Assessment, Final interview,
 *   Offer): somebody is waiting on the company at every one of them. This is
 *   the queue the recruiter owes work to.
 * - **CLOSED** — a decision exists (Hired / Rejected), or the invite was
 *   switched off (Revoked). Nothing here needs doing.
 * - **ACTIVE** — the interview itself is still outstanding: not started,
 *   mid-interview, or expired-but-still-recoverable.
 *
 * ## An expired invite stays ACTIVE on purpose
 *
 * It is the one classification worth arguing about. An expired invite looks
 * dead, and the ask was for it to leave the working list the moment it
 * expires. It must not, while it is still recoverable: `AUTO_CLOSE_GRACE_MS`
 * gives the recruiter 48 hours after expiry to hit **Resend**, and the
 * reminder flow explicitly tells them to do exactly that. Moving the row out
 * of the list at expiry would hide the recovery action during the only window
 * it exists in, and the candidate would be auto-rejected out from under a
 * recruiter who was about to re-invite them.
 *
 * So it leaves the working list when it is genuinely finished — once the
 * sweep (or the recruiter's own close-out button) has moved it to REJECTED,
 * which is also the point at which the candidate has been told. "Dead row" and
 * "row we have stopped acting on" are the same moment, and that moment is the
 * stage change, not the expiry timestamp.
 *
 * ## Stage outranks invite status
 *
 * Checked first and deliberately. A recruiter who shortlists somebody whose
 * invite later expires has made a decision, and a decision outranks a
 * deadline — the same rule the auto-close sweep follows by only ever touching
 * rows still sitting at the default stage.
 *
 * Zero Next/Prisma imports, so client components and plain-Node tests both
 * import it — same constraint as `interview-stage.ts` and `admin-roles.ts`.
 */

import { isClosedStage } from "@/lib/interview-stage";

/**
 * What the recruiter's list should SAY this invite is, which is not always
 * what the invite row says.
 *
 * Two corrections, in this order.
 *
 * **A finished interview reads as finished even if the invite never caught
 * up.** Flipping the invite to COMPLETED happens inside a try/catch in
 * `/api/interviews/[id]/complete` that deliberately swallows its error —
 * correctly, because a bookkeeping failure must never undo an interview that
 * has happened or lose the report just generated. But nothing reconciled it
 * afterwards, so a swallowed failure stranded a candidate whose interview and
 * report both exist, showing as "Expired" and filed as still-in-flight, and
 * therefore never appearing in Awaiting decision. The session is the
 * authority on whether an interview happened; the invite is bookkeeping.
 *
 * **"EXPIRED" is computed, never stored.** Nothing sweeps PENDING rows on a
 * schedule (no free Vercel cron slot — see CLAUDE.md), so it has to be
 * derived from the clock, the same way `isInviteUsable` does.
 */
export function effectiveInviteStatus(
  invite: {
    status: string;
    expiresAt: Date | string;
    session?: { status: string } | null;
  },
  now: Date = new Date()
): string {
  if (invite.session?.status === "COMPLETED") return "COMPLETED";
  if (invite.status === "COMPLETED" || invite.status === "REVOKED") return invite.status;
  const expiresAt =
    invite.expiresAt instanceof Date ? invite.expiresAt : new Date(invite.expiresAt);
  return expiresAt.getTime() > now.getTime() ? invite.status : "EXPIRED";
}

export const INVITE_WORKING_VIEWS = ["active", "awaiting", "closed"] as const;
export type InviteWorkingView = (typeof INVITE_WORKING_VIEWS)[number];

/** Every tab on the page, including the server-scoped Deleted one. */
export const INVITE_VIEW_LABELS: Record<InviteWorkingView | "deleted", string> = {
  active: "Interviews",
  awaiting: "Awaiting decision",
  closed: "Closed",
  deleted: "Deleted",
};

/**
 * `status` is the status as the LIST route reports it, which includes the
 * computed value "EXPIRED" — that one is derived from `expiresAt` and never
 * stored (see the route). Treated the same as PENDING/STARTED here, which is
 * the point of the module comment above.
 */
export function classifyInvite(invite: { status: string; stage: string }): InviteWorkingView {
  // A decision, wherever the invite got to. Stage first — see above.
  if (isClosedStage(invite.stage)) return "closed";

  // Switched off by hand. Not a decision about the person, but equally not
  // something anyone is waiting on.
  if (invite.status === "REVOKED") return "closed";

  // Sat the interview, no final decision yet. That is the whole rule, and
  // the first version of it was wrong in a way only real data showed.
  //
  // It originally also required the candidate to be at the DEFAULT stage —
  // "finished, and nobody has touched them since". On the live workspace that
  // matched **nobody**: all six candidates with completed interviews and real
  // scores had already been moved to Final interview, so the tab built to
  // answer "who is waiting on me" was empty while six people waited. The
  // extra condition described a candidate nobody had got round to yet, not a
  // candidate awaiting a decision, and those are different sets — the second
  // is the one asked for, and it contains the first.
  //
  // So anything between finishing the interview and a final Hired/Rejected
  // counts, Final interview and Offer included. Somebody is waiting on the
  // company at every one of those points.
  if (invite.status === "COMPLETED") return "awaiting";

  return "active";
}
