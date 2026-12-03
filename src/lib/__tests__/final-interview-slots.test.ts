import { describe, it, expect } from "vitest";
import {
  allSlotsLapsed,
  isSlotBookable,
  joinWindowFor,
  validateSlots,
  JOIN_OPENS_BEFORE_MS,
  JOIN_CLOSES_AFTER_END_MS,
  MAX_SLOTS,
  MIN_SLOT_LEAD_MS,
} from "@/lib/final-interview-slots";

const NOW = new Date("2026-12-03T12:00:00.000Z");
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

function at(offsetMs: number): Date {
  return new Date(NOW.getTime() + offsetMs);
}

describe("validateSlots", () => {
  it("accepts times in the future and derives each end from the duration", () => {
    const result = validateSlots([{ startsAt: at(24 * HOUR) }], 45, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.slots[0].endsAt.getTime() - result.slots[0].startsAt.getTime()).toBe(45 * MIN);
  });

  // Sorted so the candidate reads them in the order they happen, regardless
  // of the order the recruiter typed them.
  it("sorts offered times earliest first", () => {
    const result = validateSlots(
      [{ startsAt: at(72 * HOUR) }, { startsAt: at(24 * HOUR) }, { startsAt: at(48 * HOUR) }],
      30,
      NOW
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.slots.map((s) => s.startsAt.getTime())).toEqual([
      at(24 * HOUR).getTime(),
      at(48 * HOUR).getTime(),
      at(72 * HOUR).getTime(),
    ]);
  });

  // A slot ten seconds out is unbookable by the time the email arrives, so
  // offering it only wastes the candidate's one choice.
  it("refuses a time too soon to be bookable", () => {
    expect(validateSlots([{ startsAt: at(5 * MIN) }], 30, NOW)).toEqual({
      ok: false,
      reason: "TOO_SOON",
    });
    expect(validateSlots([{ startsAt: at(-HOUR) }], 30, NOW)).toEqual({
      ok: false,
      reason: "TOO_SOON",
    });
  });

  it("catches a mistyped year", () => {
    expect(validateSlots([{ startsAt: new Date("2046-01-01T10:00:00Z") }], 30, NOW)).toEqual({
      ok: false,
      reason: "TOO_FAR_AHEAD",
    });
  });

  it("refuses the same time twice", () => {
    const twice = [{ startsAt: at(24 * HOUR) }, { startsAt: at(24 * HOUR) }];
    expect(validateSlots(twice, 30, NOW)).toEqual({ ok: false, reason: "DUPLICATE_SLOT" });
  });

  it("refuses nothing, and refuses too many", () => {
    expect(validateSlots([], 30, NOW)).toEqual({ ok: false, reason: "NO_SLOTS" });
    const tooMany = Array.from({ length: MAX_SLOTS + 1 }, (_, i) => ({
      startsAt: at((24 + i) * HOUR),
    }));
    expect(validateSlots(tooMany, 30, NOW)).toEqual({ ok: false, reason: "TOO_MANY_SLOTS" });
  });

  it("accepts exactly the maximum", () => {
    const max = Array.from({ length: MAX_SLOTS }, (_, i) => ({ startsAt: at((24 + i) * HOUR) }));
    expect(validateSlots(max, 30, NOW).ok).toBe(true);
  });

  it("refuses an implausible duration", () => {
    for (const bad of [0, 5, 500, 45.5]) {
      expect(validateSlots([{ startsAt: at(24 * HOUR) }], bad, NOW)).toEqual({
        ok: false,
        reason: "INVALID_DURATION",
      });
    }
  });

  it("refuses an invalid date rather than producing NaN times", () => {
    expect(validateSlots([{ startsAt: new Date("not a date") }], 30, NOW)).toEqual({
      ok: false,
      reason: "INVALID_TIME",
    });
  });

  // All-or-nothing, unlike the batched candidate sends elsewhere: this is one
  // form, and silently dropping the slot the recruiter fat-fingered would
  // have them advertising times they never offered.
  it("refuses the whole set when one time is bad", () => {
    const mixed = [{ startsAt: at(24 * HOUR) }, { startsAt: at(2 * MIN) }];
    expect(validateSlots(mixed, 30, NOW).ok).toBe(false);
  });
});

describe("isSlotBookable", () => {
  it("is true for an open future slot", () => {
    expect(isSlotBookable({ startsAt: at(24 * HOUR), status: "OPEN" }, NOW)).toBe(true);
  });

  it("is false once booked or withdrawn", () => {
    expect(isSlotBookable({ startsAt: at(24 * HOUR), status: "BOOKED" }, NOW)).toBe(false);
    expect(isSlotBookable({ startsAt: at(24 * HOUR), status: "WITHDRAWN" }, NOW)).toBe(false);
  });

  it("is false for a slot inside the lead time", () => {
    expect(isSlotBookable({ startsAt: at(MIN_SLOT_LEAD_MS - 1000), status: "OPEN" }, NOW)).toBe(
      false
    );
  });
});

describe("joinWindowFor", () => {
  it("opens 10 minutes before the start", () => {
    const scheduled = at(HOUR);
    expect(joinWindowFor(scheduled, 45, NOW).tooEarly).toBe(true);
    const justBefore = new Date(scheduled.getTime() - JOIN_OPENS_BEFORE_MS + 1000);
    expect(joinWindowFor(scheduled, 45, justBefore).open).toBe(true);
  });

  it("is open during the interview", () => {
    const scheduled = at(HOUR);
    expect(joinWindowFor(scheduled, 45, new Date(scheduled.getTime() + 20 * MIN)).open).toBe(true);
  });

  // Deliberately generous: the person running late is usually the
  // interviewer, and locking a candidate out of their own interview because
  // the hiring manager was on another call is the worst outcome here.
  it("stays open well past the scheduled end", () => {
    const scheduled = at(HOUR);
    const justInside = new Date(
      scheduled.getTime() + 45 * MIN + JOIN_CLOSES_AFTER_END_MS - 1000
    );
    expect(joinWindowFor(scheduled, 45, justInside).open).toBe(true);
  });

  it("closes eventually", () => {
    const scheduled = at(HOUR);
    const wellAfter = new Date(scheduled.getTime() + 45 * MIN + JOIN_CLOSES_AFTER_END_MS + MIN);
    const window = joinWindowFor(scheduled, 45, wellAfter);
    expect(window.open).toBe(false);
    expect(window.tooLate).toBe(true);
  });

  // The three states need three different screens. Collapsing "too early"
  // and "too late" into one "not available" is how a candidate who arrives
  // an hour early concludes their link is broken.
  it("never reports too early and too late at once", () => {
    for (const offset of [-HOUR, 0, HOUR, 5 * HOUR]) {
      const window = joinWindowFor(at(HOUR), 45, at(offset));
      expect(window.tooEarly && window.tooLate).toBe(false);
      expect(window.open).toBe(!window.tooEarly && !window.tooLate);
    }
  });
});

describe("allSlotsLapsed", () => {
  it("is true when every offered time has gone by", () => {
    const slots = [
      { startsAt: at(-2 * HOUR), status: "OPEN" },
      { startsAt: at(-HOUR), status: "OPEN" },
    ];
    expect(allSlotsLapsed(slots, NOW)).toBe(true);
  });

  it("is false while one is still choosable", () => {
    const slots = [
      { startsAt: at(-HOUR), status: "OPEN" },
      { startsAt: at(24 * HOUR), status: "OPEN" },
    ];
    expect(allSlotsLapsed(slots, NOW)).toBe(false);
  });

  // A booked interview is not a lapsed one — it has to read as scheduled, not
  // as an offer nobody took.
  it("is true when the only remaining slot is already booked", () => {
    expect(allSlotsLapsed([{ startsAt: at(24 * HOUR), status: "BOOKED" }], NOW)).toBe(true);
  });

  it("is false with no slots at all rather than claiming they lapsed", () => {
    expect(allSlotsLapsed([], NOW)).toBe(false);
  });
});
