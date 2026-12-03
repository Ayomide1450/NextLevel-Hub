/**
 * The time rules for a human final interview: which slots a company may
 * offer, and when the candidate may actually join.
 *
 * Framework-free — no Prisma, no Next — so the rules are tested directly and
 * the recruiter UI can import them to validate before submitting. Same
 * arrangement as assessment-timer.ts, and for the same reason: these are the
 * parts where being wrong makes somebody miss their interview.
 */

/** Longest a company may schedule ahead. Catches a mistyped year. */
export const MAX_SLOT_HORIZON_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * A slot must be at least this far out.
 *
 * Not zero: a slot ten seconds in the future is unbookable by the time the
 * email arrives, and offering it only wastes the candidate's one choice.
 */
export const MIN_SLOT_LEAD_MS = 15 * 60 * 1000;

/**
 * How many times a company may offer.
 *
 * Capped because the candidate is choosing exactly once and a wall of
 * twenty options is harder than three, not easier. Floor of one because a
 * single "here is the time, confirm it" is a legitimate use.
 */
export const MAX_SLOTS = 10;

/** The join button appears this far before the start. */
export const JOIN_OPENS_BEFORE_MS = 10 * 60 * 1000;

/**
 * And stays available this long after the scheduled end.
 *
 * Deliberately generous. The person running late is usually the interviewer,
 * and a candidate locked out of their own interview at 14:46 because the
 * hiring manager was on another call is the single worst outcome this feature
 * can produce.
 */
export const JOIN_CLOSES_AFTER_END_MS = 45 * 60 * 1000;

export type SlotInput = { startsAt: Date };

export type ValidatedSlot = { startsAt: Date; endsAt: Date };

export type SlotValidation =
  | { ok: true; slots: ValidatedSlot[] }
  | { ok: false; reason: SlotRefusal };

export type SlotRefusal =
  | "NO_SLOTS"
  | "TOO_MANY_SLOTS"
  | "INVALID_TIME"
  | "TOO_SOON"
  | "TOO_FAR_AHEAD"
  | "DUPLICATE_SLOT"
  | "INVALID_DURATION";

export const SLOT_REFUSAL_MESSAGES: Record<SlotRefusal, string> = {
  NO_SLOTS: "Offer at least one time.",
  TOO_MANY_SLOTS: `Offer at most ${MAX_SLOTS} times — the candidate is choosing once, and a long list is harder than a short one.`,
  INVALID_TIME: "One of those times isn't a valid date.",
  TOO_SOON:
    "Every time has to be at least 15 minutes from now — a slot sooner than that is unbookable by the time the email arrives.",
  TOO_FAR_AHEAD: "Those times are more than 90 days out. Check the year.",
  DUPLICATE_SLOT: "You've offered the same time twice.",
  INVALID_DURATION: "The interview length has to be between 10 and 240 minutes.",
};

export function isValidDuration(durationMins: number): boolean {
  return Number.isInteger(durationMins) && durationMins >= 10 && durationMins <= 240;
}

/**
 * Turns whatever the recruiter submitted into slots with an end time, or
 * refuses the lot.
 *
 * All-or-nothing on purpose, unlike the batched candidate sends elsewhere in
 * this app: those are many independent people, where one bad row must not
 * sink the rest. This is one form a recruiter is filling in, and silently
 * dropping the one slot they fat-fingered would have them advertising times
 * they never offered.
 */
export function validateSlots(
  raw: SlotInput[],
  durationMins: number,
  now: Date = new Date()
): SlotValidation {
  if (!isValidDuration(durationMins)) return { ok: false, reason: "INVALID_DURATION" };
  if (raw.length === 0) return { ok: false, reason: "NO_SLOTS" };
  if (raw.length > MAX_SLOTS) return { ok: false, reason: "TOO_MANY_SLOTS" };

  const seen = new Set<number>();
  const slots: ValidatedSlot[] = [];

  for (const entry of raw) {
    const startsAt = entry.startsAt;
    if (!(startsAt instanceof Date) || Number.isNaN(startsAt.getTime())) {
      return { ok: false, reason: "INVALID_TIME" };
    }
    const delta = startsAt.getTime() - now.getTime();
    if (delta < MIN_SLOT_LEAD_MS) return { ok: false, reason: "TOO_SOON" };
    if (delta > MAX_SLOT_HORIZON_MS) return { ok: false, reason: "TOO_FAR_AHEAD" };
    if (seen.has(startsAt.getTime())) return { ok: false, reason: "DUPLICATE_SLOT" };
    seen.add(startsAt.getTime());

    slots.push({
      startsAt,
      endsAt: new Date(startsAt.getTime() + durationMins * 60 * 1000),
    });
  }

  // Earliest first, so the candidate reads them in the order they happen
  // regardless of the order they were typed in.
  slots.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  return { ok: true, slots };
}

/** A slot the candidate can still choose. */
export function isSlotBookable(
  slot: { startsAt: Date; status: string },
  now: Date = new Date()
): boolean {
  if (slot.status !== "OPEN") return false;
  // Past slots stay in the list but stop being choosable. Hiding them
  // entirely would make a candidate who opens the email late think the
  // company offered nothing.
  return slot.startsAt.getTime() - now.getTime() >= MIN_SLOT_LEAD_MS;
}

export type JoinWindow = {
  /** The candidate may join right now. */
  open: boolean;
  /** Before the window — show a countdown instead of a button. */
  tooEarly: boolean;
  /** After the window — the interview is over. */
  tooLate: boolean;
  opensAt: Date;
  closesAt: Date;
};

/**
 * Whether a booked interview is joinable at `now`.
 *
 * The three states are kept distinct because they need different screens: a
 * countdown, a join button, and "this has finished". Collapsing "too early"
 * and "too late" into one "not available" is how a candidate who arrives an
 * hour early concludes their link is broken and emails support.
 */
export function joinWindowFor(
  scheduledAt: Date,
  durationMins: number,
  now: Date = new Date()
): JoinWindow {
  const opensAt = new Date(scheduledAt.getTime() - JOIN_OPENS_BEFORE_MS);
  const closesAt = new Date(
    scheduledAt.getTime() + durationMins * 60 * 1000 + JOIN_CLOSES_AFTER_END_MS
  );
  const t = now.getTime();
  return {
    open: t >= opensAt.getTime() && t <= closesAt.getTime(),
    tooEarly: t < opensAt.getTime(),
    tooLate: t > closesAt.getTime(),
    opensAt,
    closesAt,
  };
}

/**
 * True when every offered time has passed with nothing booked.
 *
 * Its own concept rather than an absence of bookings, because the candidate
 * and the recruiter both need telling: the candidate must not sit on a page
 * of dead times wondering which to click, and the recruiter must know their
 * offer lapsed rather than assuming the candidate is still deciding.
 */
export function allSlotsLapsed(
  slots: Array<{ startsAt: Date; status: string }>,
  now: Date = new Date()
): boolean {
  if (slots.length === 0) return false;
  return !slots.some((slot) => isSlotBookable(slot, now));
}
