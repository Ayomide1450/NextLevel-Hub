// The clock, and nothing else.
//
// Pulled out of the route handlers and out of assessment-attempt.ts into a
// framework-free module for one reason: THE TIMER IS A SECURITY CONTROL, and
// a security control that can't be unit-tested gets verified by guessing.
// Every rule about whether an answer arrived in time is decided here, by
// functions a plain-Node test can call with an arbitrary `now`.
//
// --- The one rule that matters ---
//
// The server decides what time it is. The countdown the candidate sees is a
// rendering of `attemptEndsAt`, not a source of truth — a client-held timer
// is a timer anyone can pause from the devtools console, and the whole
// feature is a comparison between candidates that means nothing if some of
// them had longer.
//
// `attemptEndsAt` is persisted at start rather than recomputed per request,
// so a recruiter editing the template's duration, or granting someone extra
// time, cannot retroactively shorten an attempt already in progress.

import { totalAllowedSeconds } from "@/lib/assessment-roles";

/**
 * How late an answer may arrive and still be accepted.
 *
 * Not leniency — latency. An answer autosaved at T-200ms on a mobile
 * connection genuinely arrives after the deadline, and rejecting it would
 * discard real work the candidate did inside their time for reasons that are
 * entirely our side of the wire. Twelve seconds covers a bad 3G round trip
 * with room to spare, and is far too short to be worth exploiting: it buys
 * nobody enough time to look anything up.
 *
 * It applies to SAVING an answer the candidate already wrote. It does not
 * extend the attempt — openQuestionsFor stops serving once the deadline
 * passes, so there is nothing to answer in the grace window that wasn't
 * already on screen.
 */
export const ANSWER_GRACE_MS = 12_000;

export type AttemptClock = {
  startedAt: Date | null;
  attemptEndsAt: Date | null;
  durationSeconds: number | null;
  extraTimeSeconds?: number | null;
};

/**
 * The deadline for an attempt that is about to start.
 *
 * The single definition — the start route calls this, so the stored
 * `attemptEndsAt` and everything that later reads it cannot disagree about
 * how an accommodation is applied.
 */
export function deadlineFor(
  args: { durationSeconds: number | null; extraTimeSeconds?: number | null },
  startedAt: Date
): Date {
  return new Date(startedAt.getTime() + totalAllowedSeconds(args) * 1000);
}

/** Whether the candidate has begun. */
export function hasStarted(clock: AttemptClock): boolean {
  return clock.startedAt !== null && clock.attemptEndsAt !== null;
}

/**
 * Milliseconds left, floored at zero. Returns the full allowance for an
 * attempt that hasn't started — that is what the candidate is about to be
 * given, and it's what the landing page should show them before they commit.
 */
export function remainingMs(clock: AttemptClock, now: Date = new Date()): number {
  if (!clock.attemptEndsAt) return totalAllowedSeconds(clock) * 1000;
  return Math.max(0, clock.attemptEndsAt.getTime() - now.getTime());
}

export function remainingSeconds(clock: AttemptClock, now: Date = new Date()): number {
  return Math.floor(remainingMs(clock, now) / 1000);
}

/**
 * Whether questions may still be served and the candidate may still work.
 *
 * Strict: no grace at all. The grace window exists for answers already
 * written, never for new ones — handing out a question after the deadline
 * would make the grace an extension of the test.
 */
export function isAttemptOpen(clock: AttemptClock, now: Date = new Date()): boolean {
  if (!hasStarted(clock)) return false;
  return clock.attemptEndsAt!.getTime() > now.getTime();
}

/**
 * Whether an autosave or submit may still be WRITTEN.
 *
 * This is the one place ANSWER_GRACE_MS applies. See its comment for why the
 * two questions have different answers.
 */
export function canAcceptAnswer(clock: AttemptClock, now: Date = new Date()): boolean {
  if (!hasStarted(clock)) return false;
  return clock.attemptEndsAt!.getTime() + ANSWER_GRACE_MS > now.getTime();
}

/**
 * Whether the attempt ran out rather than being submitted.
 *
 * Drives the RAN_OUT_OF_TIME integrity flag, which exists to protect the
 * candidate — an unfinished test must not read to a reviewer as a weak one.
 */
export function hasTimedOut(clock: AttemptClock, now: Date = new Date()): boolean {
  if (!hasStarted(clock)) return false;
  return clock.attemptEndsAt!.getTime() <= now.getTime();
}

/**
 * "28:45" — for the candidate's countdown and the reviewer's report.
 *
 * Minutes and seconds with no hours component: the duration ceiling is 90
 * minutes plus an accommodation, and "01:30:00" on a 90-minute test reads as
 * a stopwatch rather than a deadline. Over 99 minutes it simply shows the
 * minute count, which is correct and unambiguous.
 */
export function formatRemaining(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Plain-English duration for an email, where there is no countdown to look
 * at and "1800 seconds" is not a sentence. An email client runs no
 * JavaScript, so this is the only form the deadline can take there — the
 * same constraint the scheduling plan records about spelling out timezone
 * offsets.
 */
export function describeDuration(totalSeconds: number): string {
  const minutes = Math.round(Math.max(0, totalSeconds) / 60);
  if (minutes < 60) return `${minutes} minutes`;

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const hourPart = `${hours} ${hours === 1 ? "hour" : "hours"}`;
  return rest === 0 ? hourPart : `${hourPart} ${rest} minutes`;
}
