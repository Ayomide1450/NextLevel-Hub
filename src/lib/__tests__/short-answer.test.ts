import { describe, it, expect } from "vitest";
import {
  shortAnswerReason,
  candidateShortAnswerPrompt,
  SHORT_ANSWER_MS,
} from "@/lib/short-answer";
import { summarizeIntegrity, type IntegrityTurnInput } from "@/lib/interview-integrity";

describe("shortAnswerReason", () => {
  // The exact session that prompted this: six answers of 2–4 seconds
  // transcribing to fragments, accepted, scored 10, emailed.
  it("flags the real failure that went unnoticed in production", () => {
    expect(shortAnswerReason({ durationMs: 2118, answerText: "I am a" })).toBe("VERY_SHORT");
    expect(shortAnswerReason({ durationMs: 2612, answerText: "Okay, okay." })).toBe("VERY_SHORT");
    expect(shortAnswerReason({ durationMs: 4075, answerText: "Yes, yes." })).toBe("VERY_SHORT");
  });

  it("calls an empty transcript nothing-heard, whatever the clock said", () => {
    expect(shortAnswerReason({ durationMs: 45_000, answerText: "" })).toBe("NOTHING_HEARD");
    expect(shortAnswerReason({ durationMs: 45_000, answerText: "   " })).toBe("NOTHING_HEARD");
  });

  // An unanswered question is not a capture fault. Flagging it would fire on
  // every interview a candidate ended early, which is a different fact and
  // already visible as a missing answer.
  it("does not judge a question that was never answered", () => {
    expect(shortAnswerReason({ durationMs: 2000, answerText: null })).toBeNull();
    expect(shortAnswerReason({ durationMs: 2000 })).toBeNull();
  });

  // Length of TEXT is deliberately not a signal. "Yes, I led that project" is
  // a short, real answer, and flagging it would train recruiters to ignore
  // the flag entirely.
  it("does not flag a brief but real answer that took real time to say", () => {
    expect(
      shortAnswerReason({ durationMs: 9_000, answerText: "Yes, I led that project." })
    ).toBeNull();
  });

  it("leaves a normal answer alone", () => {
    expect(
      shortAnswerReason({ durationMs: 48_000, answerText: "I ran the campaign for about..." })
    ).toBeNull();
  });

  // A typed answer has no recording. Treating a missing duration as zero
  // would flag every typed fallback, which is a choice and not a fault.
  it("ignores duration when there is none to judge", () => {
    expect(shortAnswerReason({ durationMs: null, answerText: "Short but typed." })).toBeNull();
    expect(shortAnswerReason({ answerText: "Short but typed." })).toBeNull();
    expect(shortAnswerReason({ durationMs: 0, answerText: "Short but typed." })).toBeNull();
  });

  it("treats the threshold as exclusive", () => {
    expect(shortAnswerReason({ durationMs: SHORT_ANSWER_MS, answerText: "ok" })).toBeNull();
    expect(shortAnswerReason({ durationMs: SHORT_ANSWER_MS - 1, answerText: "ok" })).toBe(
      "VERY_SHORT"
    );
  });
});

describe("candidateShortAnswerPrompt", () => {
  // Phrased about their equipment, not about their answer. "Too short" reads
  // as a judgement on what they said and invites padding; the microphone is
  // the thing actually likely to be wrong.
  it("points at the microphone rather than at the answer", () => {
    const msg = candidateShortAnswerPrompt("VERY_SHORT", 2118);

    expect(msg).toMatch(/2 seconds/);
    expect(msg).toMatch(/microphone/i);
    expect(msg).not.toMatch(/too short|say more|not good enough/i);
  });

  it("is blunter when nothing was heard at all", () => {
    expect(candidateShortAnswerPrompt("NOTHING_HEARD")).toMatch(/couldn't make out any speech/i);
  });

  it("copes without a duration", () => {
    expect(candidateShortAnswerPrompt("VERY_SHORT", null)).toMatch(/a few seconds/);
  });
});

function turn(over: Partial<IntegrityTurnInput> = {}): IntegrityTurnInput {
  return {
    turnIndex: 0,
    tabSwitchCount: 0,
    pasteCount: 0,
    noFaceMs: 0,
    multiFaceMs: 0,
    faceMonitoringSupported: true,
    hasVideo: true,
    answerText: "A full, normal answer that took a while to say.",
    videoDurationMs: 40_000,
    ...over,
  };
}

describe("summarizeIntegrity — SHORT_ANSWER", () => {
  it("reports the proportion, because 5 of 6 and 1 of 12 call for different reactions", () => {
    const turns = [
      turn({ turnIndex: 0, answerText: "I am a", videoDurationMs: 2118 }),
      turn({ turnIndex: 1, answerText: "Okay, okay.", videoDurationMs: 2612 }),
      turn({ turnIndex: 2 }),
    ];

    const flag = summarizeIntegrity(turns).flags.find((f) => f.kind === "SHORT_ANSWER");

    expect(flag).toBeDefined();
    expect(flag!.label).toMatch(/2 of 3 answers were under 5 seconds/);
    expect(flag!.questions).toEqual([1, 2]);
  });

  // The whole purpose. Without this the fairest explanation for a near-empty
  // interview is indistinguishable from the least fair conclusion about the
  // person who sat it.
  it("tells the reviewer the microphone may be the cause, not the candidate", () => {
    const flag = summarizeIntegrity([turn({ answerText: "Yes.", videoDurationMs: 1500 })]).flags.find(
      (f) => f.kind === "SHORT_ANSWER"
    );

    expect(flag!.label).toMatch(/microphone wasn't picking them up/i);
    expect(flag!.label).toMatch(/rather than that they had little to say/i);
  });

  it("counts answers with no speech separately", () => {
    const flag = summarizeIntegrity([
      turn({ turnIndex: 0, answerText: "", videoDurationMs: 3000 }),
      turn({ turnIndex: 1, answerText: "  ", videoDurationMs: 30_000 }),
    ]).flags.find((f) => f.kind === "SHORT_ANSWER");

    expect(flag!.label).toMatch(/2 with no speech detected at all/);
  });

  it("stays quiet on a normal interview, and that interview stays clean", () => {
    const summary = summarizeIntegrity([turn({ turnIndex: 0 }), turn({ turnIndex: 1 })]);

    expect(summary.flags).toHaveLength(0);
    expect(summary.clean).toBe(true);
  });

  // Callers that never captured these fields must not start producing flags
  // from absent data — missing information is not a finding.
  it("produces nothing when the caller supplies no duration", () => {
    const summary = summarizeIntegrity([
      {
        turnIndex: 0,
        tabSwitchCount: 0,
        pasteCount: 0,
        noFaceMs: 0,
        multiFaceMs: 0,
        faceMonitoringSupported: true,
        answerText: "Something was said here.",
      },
    ]);

    expect(summary.flags.find((f) => f.kind === "SHORT_ANSWER")).toBeUndefined();
  });

  // The candidate's warning and the recruiter's flag must agree about what
  // counts as too short — that is the reason the rule is one shared module
  // and not two thresholds written down twice.
  it("fires on exactly what the candidate was warned about", () => {
    const answer = { durationMs: 3100, answerText: "I got one side." };

    expect(shortAnswerReason(answer)).not.toBeNull();
    expect(
      summarizeIntegrity([turn({ answerText: answer.answerText, videoDurationMs: answer.durationMs })])
        .flags.some((f) => f.kind === "SHORT_ANSWER")
    ).toBe(true);
  });
});
