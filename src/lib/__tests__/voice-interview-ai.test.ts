import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the underlying AI layer entirely — these are unit tests for the
// interview-engine LOGIC (prompt selection, context bounding, completion
// detection, score averaging), not integration tests against a real
// provider. Keeps them fast and runnable with no network access.
vi.mock("@/lib/ai", () => ({
  generateChatReply: vi.fn(),
  generateJson: vi.fn(),
}));

import { generateChatReply, generateJson } from "@/lib/ai";
import {
  isInterviewTypeSupported,
  startInterview,
  getNextQuestion,
  generateReport,
  type InterviewConfig,
  type TranscriptTurn,
} from "@/lib/voice-interview-ai";

const mockedChatReply = generateChatReply as unknown as ReturnType<typeof vi.fn>;
const mockedJson = generateJson as unknown as ReturnType<typeof vi.fn>;

const baseConfig: InterviewConfig = {
  type: "HR",
  role: "Frontend Engineer",
  industry: "Fintech",
  experienceLevel: "mid",
  difficulty: "medium",
  targetQuestions: 6,
};

describe("isInterviewTypeSupported", () => {
  it("is true for HR (the only Phase 1 prompt builder)", () => {
    expect(isInterviewTypeSupported("HR")).toBe(true);
  });

  it("is false for every other interview type — schema/enum exist, prompts don't yet", () => {
    const others = [
      "BEHAVIOURAL",
      "TECHNICAL",
      "CASE_STUDY",
      "SCHOLARSHIP",
      "UNIVERSITY_ADMISSION",
      "VISA",
      "CUSTOM_FROM_JD",
      "CUSTOM_FROM_CV",
    ] as const;
    for (const type of others) {
      expect(isInterviewTypeSupported(type)).toBe(false);
    }
  });
});

describe("startInterview / getNextQuestion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws a clear error for an unsupported interview type", async () => {
    await expect(startInterview({ ...baseConfig, type: "TECHNICAL" })).rejects.toThrow(/not yet supported/i);
    expect(mockedChatReply).not.toHaveBeenCalled();
  });

  it("returns the opening question from the AI reply, trimmed", async () => {
    mockedChatReply.mockResolvedValue("  Tell me about yourself.  ");

    const question = await startInterview(baseConfig);

    expect(question).toBe("Tell me about yourself.");
    expect(mockedChatReply).toHaveBeenCalledTimes(1);
  });

  it("detects the completion token and reports done:true", async () => {
    mockedChatReply.mockResolvedValue("[INTERVIEW_COMPLETE]");

    const result = await getNextQuestion(baseConfig, [
      { turnIndex: 0, questionText: "Q1", answerText: "A1" },
    ]);

    expect(result).toEqual({ done: true });
  });

  it("returns the next question when not done", async () => {
    mockedChatReply.mockResolvedValue("What's your greatest strength?");

    const result = await getNextQuestion(baseConfig, [{ turnIndex: 0, questionText: "Q1", answerText: "A1" }]);

    expect(result).toEqual({ done: false, question: "What's your greatest strength?" });
  });

  it("bounds context to the last 12 turns", async () => {
    mockedChatReply.mockResolvedValue("Next question");
    const manyTurns: TranscriptTurn[] = Array.from({ length: 20 }, (_, i) => ({
      turnIndex: i,
      questionText: `Q${i}`,
      answerText: `A${i}`,
    }));

    await getNextQuestion(baseConfig, manyTurns);

    const messages = mockedChatReply.mock.calls[0][0] as { role: string; content: string }[];
    // 1 system message + (12 turns * 2 messages each, since every turn here has an answer)
    expect(messages.length).toBe(1 + 12 * 2);
    // The earliest included turn should be turn 8 (20 - 12), not turn 0.
    expect(messages[1].content).toBe("Q8");
  });

  it("omits the user message for a turn with no answer yet (mid-conversation resume case)", async () => {
    mockedChatReply.mockResolvedValue("Next question");

    await getNextQuestion(baseConfig, [{ turnIndex: 0, questionText: "Q1", answerText: null }]);

    const messages = mockedChatReply.mock.calls[0][0] as { role: string; content: string }[];
    expect(messages).toHaveLength(2); // system + the unanswered question, no trailing user turn
  });
});

describe("generateReport", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const rawReport = {
    subScores: {
      contentRelevance: 80,
      structureAndClarity: 70,
      specificityAndExamples: 60,
      communicationSkills: 90,
      confidence: 50,
      roleFit: 85,
      professionalism: 95,
    },
    strengths: ["Clear examples"],
    weaknesses: ["Too brief"],
    exampleBetterAnswers: [{ question: "Q1", suggestion: "Try mentioning a specific metric." }],
    resources: ["STAR method"],
  };

  it("computes overallScore as the average of the 7 sub-scores, rounded", async () => {
    mockedJson.mockResolvedValue(rawReport);

    const report = await generateReport(baseConfig, [{ turnIndex: 0, questionText: "Q1", answerText: "A1" }]);

    const values = Object.values(rawReport.subScores);
    const expectedAverage = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
    expect(report.overallScore).toBe(expectedAverage);
    expect(report.subScores).toEqual(rawReport.subScores);
  });

  it("handles a rounding edge case (average lands on x.5)", async () => {
    mockedJson.mockResolvedValue({
      ...rawReport,
      subScores: { ...rawReport.subScores, professionalism: 96 }, // makes the average land on a clean .5 boundary
    });

    const report = await generateReport(baseConfig, [{ turnIndex: 0, questionText: "Q1", answerText: "A1" }]);

    const values = Object.values({ ...rawReport.subScores, professionalism: 96 });
    const expectedAverage = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
    expect(report.overallScore).toBe(expectedAverage);
  });
});
