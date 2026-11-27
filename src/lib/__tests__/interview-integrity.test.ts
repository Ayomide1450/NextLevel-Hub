import { describe, it, expect } from "vitest";
import { summarizeIntegrity, type IntegrityTurnInput } from "@/lib/interview-integrity";

// Defaults for a clean, fully-monitored answer — each test overrides only
// the one signal it's about, so a new column on InterviewTurn doesn't mean
// editing every case here.
function turn(overrides: Partial<IntegrityTurnInput> = {}): IntegrityTurnInput {
  return {
    turnIndex: 0,
    tabSwitchCount: 0,
    pasteCount: 0,
    noFaceMs: 0,
    multiFaceMs: 0,
    faceMonitoringSupported: true,
    ...overrides,
  };
}

describe("summarizeIntegrity — clean results", () => {
  it("reports clean when monitoring worked and nothing was observed", () => {
    const result = summarizeIntegrity([turn({ turnIndex: 0 }), turn({ turnIndex: 1 })]);
    expect(result.flags).toEqual([]);
    expect(result.faceMonitoringAvailable).toBe(true);
    expect(result.clean).toBe(true);
  });

  it("is NOT clean when face monitoring was unavailable, even with zero signals", () => {
    // The distinction that matters most in this module: an unmonitored
    // interview must never render as a reassuring "no concerns" result.
    const result = summarizeIntegrity([turn({ faceMonitoringSupported: false })]);
    expect(result.flags).toEqual([]);
    expect(result.faceMonitoringAvailable).toBe(false);
    expect(result.clean).toBe(false);
  });

  it("treats an empty session as unmonitored rather than clean", () => {
    const result = summarizeIntegrity([]);
    expect(result.faceMonitoringAvailable).toBe(false);
    expect(result.clean).toBe(false);
  });
});

describe("summarizeIntegrity — tab switches", () => {
  it("ignores a couple of focus changes as ordinary computer use", () => {
    const result = summarizeIntegrity([turn({ turnIndex: 0, tabSwitchCount: 1 }), turn({ turnIndex: 1, tabSwitchCount: 1 })]);
    expect(result.flags).toEqual([]);
    expect(result.clean).toBe(true);
  });

  it("flags once the session total reaches the threshold", () => {
    const result = summarizeIntegrity([
      turn({ turnIndex: 0, tabSwitchCount: 2 }),
      turn({ turnIndex: 1, tabSwitchCount: 0 }),
      turn({ turnIndex: 2, tabSwitchCount: 1 }),
    ]);
    const flag = result.flags.find((f) => f.kind === "TAB_SWITCH");
    expect(flag).toBeDefined();
    // Totals across the session, but attributes to the questions it
    // actually happened on — 1-based, since that's what the report shows.
    expect(flag!.questions).toEqual([1, 3]);
    expect(flag!.label).toContain("3 times");
    expect(result.clean).toBe(false);
  });

  it("sums thinly-spread switches that no per-answer threshold would catch", () => {
    const turns = [0, 1, 2, 3].map((i) => turn({ turnIndex: i, tabSwitchCount: 1 }));
    expect(summarizeIntegrity(turns).flags.some((f) => f.kind === "TAB_SWITCH")).toBe(true);
  });
});

describe("summarizeIntegrity — paste", () => {
  it("flags even a single paste", () => {
    const result = summarizeIntegrity([turn({ turnIndex: 2, pasteCount: 1 })]);
    const flag = result.flags.find((f) => f.kind === "PASTE");
    expect(flag).toBeDefined();
    expect(flag!.label).toContain("1 time");
    expect(flag!.questions).toEqual([3]);
  });

  it("totals pastes across answers and lists each affected question", () => {
    const result = summarizeIntegrity([
      turn({ turnIndex: 0, pasteCount: 2 }),
      turn({ turnIndex: 1, pasteCount: 0 }),
      turn({ turnIndex: 2, pasteCount: 3 }),
    ]);
    const flag = result.flags.find((f) => f.kind === "PASTE")!;
    expect(flag.label).toContain("5 times");
    expect(flag.questions).toEqual([1, 3]);
  });
});

describe("summarizeIntegrity — face presence", () => {
  it("ignores short detection gaps", () => {
    expect(summarizeIntegrity([turn({ noFaceMs: 4_000 })]).flags).toEqual([]);
  });

  it("flags a sustained absence and reports the worst single answer", () => {
    const result = summarizeIntegrity([
      turn({ turnIndex: 0, noFaceMs: 12_000 }),
      turn({ turnIndex: 1, noFaceMs: 25_000 }),
    ]);
    const flag = result.flags.find((f) => f.kind === "NO_FACE")!;
    expect(flag.label).toContain("25s");
    expect(flag.questions).toEqual([1, 2]);
  });

  it("flags a sustained second face", () => {
    const result = summarizeIntegrity([turn({ turnIndex: 0, multiFaceMs: 9_000 })]);
    expect(result.flags.find((f) => f.kind === "MULTI_FACE")).toBeDefined();
  });

  it("ignores someone briefly walking through frame", () => {
    expect(summarizeIntegrity([turn({ multiFaceMs: 2_000 })]).flags).toEqual([]);
  });

  it("never derives face findings from unmonitored answers", () => {
    // An unsupported browser leaves these counters at 0. Without the
    // `monitored` filter those zeroes would read as "a face was present",
    // silently converting missing data into a clean result — and an
    // unsupported answer must likewise never produce a NO_FACE flag from
    // whatever junk a tampered client sent.
    const result = summarizeIntegrity([
      turn({ turnIndex: 0, faceMonitoringSupported: false, noFaceMs: 60_000, multiFaceMs: 60_000 }),
    ]);
    expect(result.flags).toEqual([]);
    expect(result.faceMonitoringAvailable).toBe(false);
    expect(result.clean).toBe(false);
  });

  it("evaluates only the monitored answers in a mixed session", () => {
    const result = summarizeIntegrity([
      turn({ turnIndex: 0, faceMonitoringSupported: false, noFaceMs: 60_000 }),
      turn({ turnIndex: 1, faceMonitoringSupported: true, noFaceMs: 15_000 }),
    ]);
    const flag = result.flags.find((f) => f.kind === "NO_FACE")!;
    expect(flag.questions).toEqual([2]);
    expect(flag.label).toContain("15s");
    expect(result.faceMonitoringAvailable).toBe(true);
  });
});

describe("summarizeIntegrity — missing video", () => {
  it("reports a missing recording without implying why it is missing", () => {
    const result = summarizeIntegrity([
      turn({ turnIndex: 0, hasVideo: true }),
      turn({ turnIndex: 1, hasVideo: false }),
      turn({ turnIndex: 2, hasVideo: false }),
    ]);
    const flag = result.flags.find((f) => f.kind === "VIDEO_MISSING")!;
    expect(flag.label).toBe("No video recording was saved for questions 2 and 3.");
    expect(flag.questions).toEqual([2, 3]);
    expect(result.clean).toBe(false);
  });

  it("does not report missing video when the caller does not supply that signal", () => {
    expect(summarizeIntegrity([turn()]).flags).toEqual([]);
  });
});

describe("summarizeIntegrity — wording", () => {
  it("reads naturally for one, two, and three affected questions", () => {
    const one = summarizeIntegrity([turn({ turnIndex: 0, pasteCount: 1 })]).flags[0].label;
    expect(one).toContain("question 1");
    expect(one).not.toContain("questions");

    const two = summarizeIntegrity([
      turn({ turnIndex: 0, pasteCount: 1 }),
      turn({ turnIndex: 1, pasteCount: 1 }),
    ]).flags[0].label;
    expect(two).toContain("questions 1 and 2");

    const three = summarizeIntegrity([
      turn({ turnIndex: 0, pasteCount: 1 }),
      turn({ turnIndex: 1, pasteCount: 1 }),
      turn({ turnIndex: 2, pasteCount: 1 }),
    ]).flags[0].label;
    expect(three).toContain("questions 1, 2 and 3");
  });

  it("never emits a verdict — only observations", () => {
    // Guards the module's whole premise: these are flags for a human, not
    // an accusation. If someone later adds "likely cheating" wording, this
    // fails.
    const result = summarizeIntegrity([
      turn({ turnIndex: 0, tabSwitchCount: 9, pasteCount: 4, noFaceMs: 30_000, multiFaceMs: 30_000 }),
    ]);
    expect(result.flags).toHaveLength(4);
    const allText = result.flags.map((f) => f.label).join(" ").toLowerCase();
    for (const word of ["cheat", "fraud", "suspicious", "reject", "fail", "dishonest"]) {
      expect(allText).not.toContain(word);
    }
    expect(result).not.toHaveProperty("cheated");
  });
});
