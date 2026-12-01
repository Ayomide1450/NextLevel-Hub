import { describe, it, expect } from "vitest";
import {
  ANSWER_GRACE_MS,
  canAcceptAnswer,
  deadlineFor,
  describeDuration,
  formatRemaining,
  hasStarted,
  hasTimedOut,
  isAttemptOpen,
  remainingSeconds,
} from "@/lib/assessment-timer";

// The timer is a security control: it is the only thing making a comparison
// between candidates mean anything. Every rule gets an explicit `now`.
const START = new Date("2026-12-01T10:00:00.000Z");
const THIRTY_MIN = 30 * 60;

function clock(overrides: Partial<Parameters<typeof isAttemptOpen>[0]> = {}) {
  return {
    startedAt: START,
    attemptEndsAt: new Date(START.getTime() + THIRTY_MIN * 1000),
    durationSeconds: THIRTY_MIN,
    extraTimeSeconds: 0,
    ...overrides,
  };
}

function at(minutes: number, seconds = 0): Date {
  return new Date(START.getTime() + minutes * 60_000 + seconds * 1000);
}

describe("deadlineFor", () => {
  it("is start plus the standard duration", () => {
    expect(deadlineFor({ durationSeconds: THIRTY_MIN }, START).toISOString()).toBe(
      "2026-12-01T10:30:00.000Z"
    );
  });

  it("includes an accommodation", () => {
    expect(
      deadlineFor({ durationSeconds: THIRTY_MIN, extraTimeSeconds: 10 * 60 }, START).toISOString()
    ).toBe("2026-12-01T10:40:00.000Z");
  });
});

describe("hasStarted", () => {
  it("needs both the start stamp and the deadline", () => {
    expect(hasStarted(clock())).toBe(true);
    expect(hasStarted(clock({ startedAt: null }))).toBe(false);
    expect(hasStarted(clock({ attemptEndsAt: null }))).toBe(false);
  });
});

describe("isAttemptOpen — serving questions", () => {
  it("is open inside the window", () => {
    expect(isAttemptOpen(clock(), at(29, 59))).toBe(true);
  });

  it("closes exactly on the deadline", () => {
    expect(isAttemptOpen(clock(), at(30))).toBe(false);
  });

  it("gets NO grace at all", () => {
    // The grace window is for answers already written. Serving a question
    // after the deadline would turn it into an extension of the test.
    expect(isAttemptOpen(clock(), new Date(at(30).getTime() + 1_000))).toBe(false);
  });

  it("is closed before the candidate starts", () => {
    expect(isAttemptOpen(clock({ startedAt: null, attemptEndsAt: null }), START)).toBe(false);
  });
});

describe("canAcceptAnswer — the grace window", () => {
  it("accepts an answer inside the window", () => {
    expect(canAcceptAnswer(clock(), at(29))).toBe(true);
  });

  it("accepts an answer that arrived a few seconds late", () => {
    // Latency, not leniency: an answer autosaved at T-200ms on a mobile
    // connection genuinely lands after the deadline, and discarding real
    // work for reasons entirely on our side of the wire is not acceptable.
    expect(canAcceptAnswer(clock(), new Date(at(30).getTime() + ANSWER_GRACE_MS - 1_000))).toBe(true);
  });

  it("rejects an answer past the grace window", () => {
    expect(canAcceptAnswer(clock(), new Date(at(30).getTime() + ANSWER_GRACE_MS + 1))).toBe(false);
  });

  it("keeps the grace far too short to look anything up", () => {
    expect(ANSWER_GRACE_MS).toBeLessThanOrEqual(30_000);
  });

  it("rejects an answer before the attempt starts", () => {
    expect(canAcceptAnswer(clock({ startedAt: null, attemptEndsAt: null }), START)).toBe(false);
  });
});

describe("remainingSeconds", () => {
  it("counts down", () => {
    expect(remainingSeconds(clock(), at(10))).toBe(20 * 60);
  });

  it("floors at zero rather than going negative", () => {
    expect(remainingSeconds(clock(), at(45))).toBe(0);
  });

  it("shows the full allowance before the attempt starts", () => {
    // What the candidate is about to be given — the landing page shows this
    // before they commit.
    const notStarted = clock({ startedAt: null, attemptEndsAt: null, extraTimeSeconds: 600 });
    expect(remainingSeconds(notStarted, START)).toBe(THIRTY_MIN + 600);
  });
});

describe("hasTimedOut", () => {
  it("is true once the deadline passes", () => {
    expect(hasTimedOut(clock(), at(30))).toBe(true);
    expect(hasTimedOut(clock(), at(29, 59))).toBe(false);
  });

  it("is false for an attempt that never started", () => {
    // An untouched assessment has not "run out of time" — it was never
    // sat, and flagging it as timed out would mislead the reviewer.
    expect(hasTimedOut(clock({ startedAt: null, attemptEndsAt: null }), at(999))).toBe(false);
  });
});

describe("formatRemaining", () => {
  it("renders minutes and seconds", () => {
    expect(formatRemaining(28 * 60 + 45)).toBe("28:45");
    expect(formatRemaining(65)).toBe("01:05");
    expect(formatRemaining(9)).toBe("00:09");
  });

  it("shows zero rather than a negative clock", () => {
    expect(formatRemaining(0)).toBe("00:00");
    expect(formatRemaining(-30)).toBe("00:00");
  });

  it("keeps counting in minutes past an hour", () => {
    // "01:30:00" on a 90-minute test reads as a stopwatch, not a deadline.
    expect(formatRemaining(90 * 60)).toBe("90:00");
  });
});

describe("describeDuration — for email, where there is no countdown", () => {
  it("says minutes", () => {
    expect(describeDuration(30 * 60)).toBe("30 minutes");
  });

  it("says hours when it is hours", () => {
    expect(describeDuration(60 * 60)).toBe("1 hour");
    expect(describeDuration(90 * 60)).toBe("1 hour 30 minutes");
    expect(describeDuration(120 * 60)).toBe("2 hours");
  });

  it("never produces a negative or raw-seconds string", () => {
    expect(describeDuration(-5)).toBe("0 minutes");
  });
});
