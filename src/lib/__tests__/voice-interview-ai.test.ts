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
  countAnsweredTurns,
  findPendingTurn,
  hasReachedQuestionCap,
  nextTurnIndexAfter,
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
  it("is true for HR (the original Phase 1 prompt builder)", () => {
    expect(isInterviewTypeSupported("HR")).toBe(true);
  });

  it("is true for CUSTOM_FROM_JD, added for company-referred interviews", () => {
    // Gained a prompt builder when AI Interview grew an invite flow for
    // candidates a company sourced off-platform: the pasted job description
    // is the only thing those interviews can be built from, since there's
    // no Opportunity row or application on file.
    expect(isInterviewTypeSupported("CUSTOM_FROM_JD")).toBe(true);
  });

  it("is false for the interview types that still have no prompt builder", () => {
    const others = [
      "BEHAVIOURAL",
      "TECHNICAL",
      "CASE_STUDY",
      "SCHOLARSHIP",
      "UNIVERSITY_ADMISSION",
      "VISA",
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

  it("tells the model follow-ups count toward the exact question cap", async () => {
    mockedChatReply.mockResolvedValue("Q");
    await startInterview({ ...baseConfig, targetQuestions: 4 });

    const prompt = mockedChatReply.mock.calls[0][0][0].content as string;
    expect(prompt).toContain("EXACTLY 4 questions in total");
    expect(prompt).toContain("that follow-up counts toward the 4-question");
    expect(prompt).not.toContain("not counting follow-ups");
  });
});

describe("interview flow helpers", () => {
  const turns: TranscriptTurn[] = [
    { turnIndex: 0, questionText: "Q1", answerText: "A1" },
    { turnIndex: 1, questionText: "Q2", answerText: "  " },
    { turnIndex: 2, questionText: "Q3", answerText: null },
  ];

  it("counts only answered turns", () => {
    expect(countAnsweredTurns(turns)).toBe(2);
  });

  it("stops at the configured question cap", () => {
    expect(hasReachedQuestionCap(turns, 4)).toBe(false);
    expect(hasReachedQuestionCap(turns, 1)).toBe(true);
    expect(hasReachedQuestionCap(turns, 0)).toBe(true);
  });

  it("finds an already-created pending turn before generating another", () => {
    expect(findPendingTurn(turns, 0)).toMatchObject({ turnIndex: 2, questionText: "Q3" });
    expect(findPendingTurn(turns, 2)).toBeUndefined();
  });

  it("creates the next turn after the highest existing index", () => {
    expect(nextTurnIndexAfter(turns)).toBe(3);
    expect(nextTurnIndexAfter([])).toBe(0);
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

  it("numbers transcript questions from 1", async () => {
    mockedJson.mockResolvedValue(rawReport);

    await generateReport(baseConfig, [{ turnIndex: 0, questionText: "First question", answerText: "A1" }]);

    const transcript = mockedJson.mock.calls[0][0][1].content as string;
    expect(transcript).toContain("Q1: First question");
    expect(transcript).not.toContain("Q0:");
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

  // A dimension the model leaves out must not become a 0: a 0 reads as
  // "scored, and scored badly" in the report UI, and averaging it in drops
  // the candidate's overall score by a seventh per omission.
  it("omits sub-scores the model didn't return instead of scoring them 0", async () => {
    mockedJson.mockResolvedValue({
      ...rawReport,
      subScores: { contentRelevance: 80, structureAndClarity: 70 },
    });

    const report = await generateReport(baseConfig, [{ turnIndex: 0, questionText: "Q1", answerText: "A1" }]);

    expect(report.subScores).toEqual({ contentRelevance: 80, structureAndClarity: 70 });
    expect("confidence" in report.subScores).toBe(false);
    expect(report.overallScore).toBe(75); // average of the two present, not 150/7
  });

  it("drops non-numeric sub-scores rather than coercing them", async () => {
    mockedJson.mockResolvedValue({
      ...rawReport,
      subScores: {
        contentRelevance: 80,
        structureAndClarity: null,
        specificityAndExamples: "",
        communicationSkills: "not applicable",
        confidence: "60",
        roleFit: 40,
      },
    });

    const report = await generateReport(baseConfig, [{ turnIndex: 0, questionText: "Q1", answerText: "A1" }]);

    expect(report.subScores).toEqual({ contentRelevance: 80, confidence: 60, roleFit: 40 });
    expect(report.overallScore).toBe(60);
  });

  it("clamps out-of-range sub-scores into 0-100", async () => {
    mockedJson.mockResolvedValue({
      ...rawReport,
      subScores: { contentRelevance: 140, structureAndClarity: -20, roleFit: 50.4 },
    });

    const report = await generateReport(baseConfig, [{ turnIndex: 0, questionText: "Q1", answerText: "A1" }]);

    expect(report.subScores).toEqual({ contentRelevance: 100, structureAndClarity: 0, roleFit: 50 });
  });

  it("returns a 0 overall score, not NaN, when no sub-scores come back at all", async () => {
    mockedJson.mockResolvedValue({ ...rawReport, subScores: {} });

    const report = await generateReport(baseConfig, [{ turnIndex: 0, questionText: "Q1", answerText: "A1" }]);

    expect(report.subScores).toEqual({});
    expect(report.overallScore).toBe(0);
  });
});

describe("CUSTOM_FROM_JD prompt building", () => {
  beforeEach(() => vi.clearAllMocks());

  const jdConfig: InterviewConfig = {
    type: "CUSTOM_FROM_JD",
    role: "Senior ICU Nurse",
    industry: null,
    experienceLevel: "senior",
    difficulty: "hard",
    targetQuestions: 6,
    jobDescription: "Must hold an active RN licence and have 5+ years of critical-care experience with ventilated patients.",
  };

  function systemPromptFromLastCall(): string {
    const messages = mockedChatReply.mock.calls[0][0];
    return messages[0].content as string;
  }

  it("puts the job description into the system prompt", async () => {
    mockedChatReply.mockResolvedValue("Tell me about your critical-care experience.");
    await startInterview(jdConfig);

    const prompt = systemPromptFromLastCall();
    expect(prompt).toContain("active RN licence");
    expect(prompt).toContain("Senior ICU Nurse");
  });

  it("tells the model the candidate can't see the JD", async () => {
    // The whole premise of a company-referred interview: the candidate was
    // approached directly and never read a job posting, so questions that
    // assume they know the requirements are unanswerable.
    mockedChatReply.mockResolvedValue("Q");
    await startInterview(jdConfig);
    expect(systemPromptFromLastCall()).toContain("cannot see the job description");
  });

  it("caps how much pasted JD text reaches the model", async () => {
    // The system prompt is rebuilt on EVERY turn, so an unbounded paste
    // would multiply token cost by the number of questions.
    mockedChatReply.mockResolvedValue("Q");
    const huge = "x".repeat(20_000);
    await startInterview({ ...jdConfig, jobDescription: huge });

    const prompt = systemPromptFromLastCall();
    expect(prompt).toContain("x".repeat(6000));
    expect(prompt).not.toContain("x".repeat(6001));
  });

  it("still builds a prompt when no job description was supplied", async () => {
    // Shouldn't throw — an older session row predating the column, or a
    // config built by hand, must degrade rather than crash the interview.
    mockedChatReply.mockResolvedValue("Q");
    await expect(startInterview({ ...jdConfig, jobDescription: null })).resolves.toBe("Q");
  });

  it("scores roleFit against the job description", async () => {
    mockedJson.mockResolvedValue({
      subScores: {
        contentRelevance: 70, structureAndClarity: 70, specificityAndExamples: 70,
        communicationSkills: 70, confidence: 70, roleFit: 70, professionalism: 70,
      },
      strengths: [], weaknesses: [], exampleBetterAnswers: [], resources: [],
    });

    const turns: TranscriptTurn[] = [{ turnIndex: 0, questionText: "Q", answerText: "A" }];
    await generateReport(jdConfig, turns);

    const prompt = mockedJson.mock.calls[0][0][0].content as string;
    expect(prompt).toContain("active RN licence");
    expect(prompt).toContain("roleFit");
  });

  it("does not leak a job description into a non-JD interview's scoring prompt", async () => {
    mockedJson.mockResolvedValue({
      subScores: {
        contentRelevance: 70, structureAndClarity: 70, specificityAndExamples: 70,
        communicationSkills: 70, confidence: 70, roleFit: 70, professionalism: 70,
      },
      strengths: [], weaknesses: [], exampleBetterAnswers: [], resources: [],
    });

    const turns: TranscriptTurn[] = [{ turnIndex: 0, questionText: "Q", answerText: "A" }];
    await generateReport({ ...baseConfig, jobDescription: "SHOULD NOT APPEAR" }, turns);

    expect(mockedJson.mock.calls[0][0][0].content as string).not.toContain("SHOULD NOT APPEAR");
  });
});
