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

import { clampExtraTimeSeconds, totalAllowedSeconds } from "@/lib/assessment-roles";
import {
  clampSectionDuration,
  planTotalSeconds,
  type SectionPlanEntry,
} from "@/lib/assessment-sections";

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

// --- The per-section clock ----------------------------------------------
//
// The battery has four sections and each is timed separately. One clock
// across the whole thing is the obvious design and the wrong one: a
// candidate who spends forty of their forty-five minutes on the English
// section never reaches the role questions, and the resulting report says
// nothing about them while reading exactly like a failure. Every real
// aptitude battery is administered section by section for this reason.
//
// `sectionEndsAt` is stamped when the candidate ENTERS a section, not when
// the battery starts, and is persisted for the same reason `attemptEndsAt`
// is: so nothing can retroactively shorten a section already running.
//
// `attemptEndsAt` is kept as a whole-battery backstop. It is strictly looser
// than the sum of the section clocks — a candidate who takes a two-minute
// breather between sections should not lose the time — so in practice the
// section clock is what ends a section and the backstop only catches an
// attempt left open for hours.

export type SectionClock = {
  /** Snapshot from CandidateAssessment.sectionsJson. */
  plan: readonly SectionPlanEntry[];
  sectionIndex: number;
  sectionEndsAt: Date | null;
};

/**
 * How much slack the whole-battery backstop gets on top of the sum of the
 * section clocks.
 *
 * Generous on purpose. The backstop exists to stop an abandoned attempt
 * sitting open forever, not to police the gaps between sections — somebody
 * who stands up for five minutes between the quantitative and personality
 * sections is behaving normally, and burning them for it would make the
 * backstop a second, hidden deadline.
 */
export const BATTERY_SLACK_SECONDS = 20 * 60;

/**
 * Per-section allowances with an accommodation applied.
 *
 * Extra time is distributed PROPORTIONALLY across the sections rather than
 * added to one of them. "+50% time" is what an accommodation actually
 * grants; adding the whole allowance to the last section would give a
 * candidate with a documented need no extra time at all on the first three,
 * which is not the adjustment anyone agreed to.
 *
 * The last section absorbs any rounding remainder, so the per-section
 * allowances always sum to exactly the total the candidate was promised —
 * otherwise the email says one number and the clocks add up to another.
 */
export function sectionAllowances(
  plan: readonly SectionPlanEntry[],
  extraTimeSeconds: number | null | undefined
): number[] {
  const extra = clampExtraTimeSeconds(extraTimeSeconds ?? 0);
  const base = planTotalSeconds(plan);
  if (plan.length === 0) return [];
  if (extra <= 0 || base <= 0) return plan.map((entry) => entry.durationSeconds);

  const target = base + extra;
  const scaled = plan.map((entry) =>
    clampSectionDuration(Math.round((entry.durationSeconds / base) * target))
  );

  const drift = target - scaled.reduce((sum, n) => sum + n, 0);
  scaled[scaled.length - 1] = clampSectionDuration(scaled[scaled.length - 1] + drift);
  return scaled;
}

/** Seconds allowed for one section, accommodation included. */
export function sectionAllowanceSeconds(
  plan: readonly SectionPlanEntry[],
  sectionIndex: number,
  extraTimeSeconds: number | null | undefined
): number {
  return sectionAllowances(plan, extraTimeSeconds)[sectionIndex] ?? 0;
}

/** The deadline for a section the candidate is entering right now. */
export function sectionDeadlineFor(
  plan: readonly SectionPlanEntry[],
  sectionIndex: number,
  extraTimeSeconds: number | null | undefined,
  enteredAt: Date
): Date {
  const seconds = sectionAllowanceSeconds(plan, sectionIndex, extraTimeSeconds);
  return new Date(enteredAt.getTime() + seconds * 1000);
}

/**
 * The whole-battery backstop deadline, stamped once at start.
 *
 * Sum of every section plus BATTERY_SLACK_SECONDS. Replaces the old
 * single-duration `deadlineFor` for battery assessments; `deadlineFor` is
 * kept for the single-section rows that predate the battery.
 */
export function batteryDeadlineFor(
  plan: readonly SectionPlanEntry[],
  extraTimeSeconds: number | null | undefined,
  startedAt: Date
): Date {
  const total = sectionAllowances(plan, extraTimeSeconds).reduce((sum, n) => sum + n, 0);
  return new Date(startedAt.getTime() + (total + BATTERY_SLACK_SECONDS) * 1000);
}

/**
 * Total time a candidate is allowed, for DISPLAY and for the reminder email.
 *
 * Falls back to the single `durationSeconds` column when the section plan is
 * empty, which is exactly the shape of every assessment issued before the
 * battery existed: `sectionsJson` is null on those rows, `parseSectionPlan`
 * correctly returns [], and summing that gives 0. Without this fallback a
 * recruiter's list renders every historical assessment as "0 min" — a
 * finished 30-minute test reads as one that was never configured. Found in a
 * browser against real pre-battery rows, not by any test.
 *
 * Display only. The clocks that actually govern a running attempt come from
 * `sectionAllowances`/`batteryDeadlineFor` and must NOT use this — a legacy
 * row has no sections to run.
 */
export function totalAllowedSecondsForDisplay(
  plan: readonly SectionPlanEntry[],
  durationSeconds: number | null | undefined,
  extraTimeSeconds: number | null | undefined
): number {
  if (plan.length > 0) {
    return sectionAllowances(plan, extraTimeSeconds).reduce((sum, n) => sum + n, 0);
  }
  const base = Math.max(0, durationSeconds ?? 0);
  return base > 0 ? base + clampExtraTimeSeconds(extraTimeSeconds ?? 0) : 0;
}

export function hasEnteredSection(clock: SectionClock): boolean {
  return clock.sectionEndsAt !== null;
}

export function sectionRemainingMs(clock: SectionClock, now: Date = new Date()): number {
  if (!clock.sectionEndsAt) {
    return sectionAllowanceSeconds(clock.plan, clock.sectionIndex, 0) * 1000;
  }
  return Math.max(0, clock.sectionEndsAt.getTime() - now.getTime());
}

export function sectionRemainingSeconds(clock: SectionClock, now: Date = new Date()): number {
  return Math.floor(sectionRemainingMs(clock, now) / 1000);
}

/**
 * Whether this section's questions may still be served.
 *
 * Strict, no grace — the same rule and the same reason as isAttemptOpen:
 * handing out a question after the deadline would turn the save grace into
 * an extension of the test.
 */
export function isSectionOpen(clock: SectionClock, now: Date = new Date()): boolean {
  if (!hasEnteredSection(clock)) return false;
  return clock.sectionEndsAt!.getTime() > now.getTime();
}

/** Whether an answer in this section may still be WRITTEN. The grace applies here. */
export function canAcceptSectionAnswer(clock: SectionClock, now: Date = new Date()): boolean {
  if (!hasEnteredSection(clock)) return false;
  return clock.sectionEndsAt!.getTime() + ANSWER_GRACE_MS > now.getTime();
}

/** Whether this section's clock ran out rather than the candidate moving on. */
export function sectionTimedOut(clock: SectionClock, now: Date = new Date()): boolean {
  if (!hasEnteredSection(clock)) return false;
  return clock.sectionEndsAt!.getTime() <= now.getTime();
}

export function isLastSection(clock: SectionClock): boolean {
  return clock.sectionIndex >= clock.plan.length - 1;
}

/**
 * The section a candidate should be in, given where they are and whether
 * their current section has expired.
 *
 * Returns null once the battery is finished. Advancing on expiry is
 * deliberate and is the reason a stalled section cannot strand an attempt:
 * if somebody closes their laptop during the English section and comes back
 * an hour later, they resume at the quantitative section with its full
 * clock, rather than finding the whole battery dead.
 */
export function resolveCurrentSection(
  clock: SectionClock,
  now: Date = new Date()
): number | null {
  let index = clock.sectionIndex;
  if (index >= clock.plan.length) return null;

  // Only the section they are actually in can expire; later sections have
  // no deadline stamped yet.
  if (hasEnteredSection(clock) && sectionTimedOut(clock, now)) {
    index += 1;
  }
  return index >= clock.plan.length ? null : index;
}
