import { generateChatReply, generateJson, type ChatMessage } from "@/lib/ai";
import type { InterviewType } from "@prisma/client";

// The "swap AI provider easily" layer for AI Voice Interview — a stateless,
// turn-based text conversation manager sitting entirely on top of
// generateChatReply/generateJson (src/lib/ai.ts). It never talks to a
// provider directly, same rule as every other AI feature in this app, and
// has no idea a given answer originated from a voice transcript rather
// than typed text.
//
// Statelessness is deliberate, not an oversight: Vercel serverless
// functions share no memory between invocations, so there is no in-memory
// "session" living across a user's turns — every call here is handed the
// FULL turn history (reloaded from Postgres by the caller) and reconstructs
// the conversation from scratch. InterviewSession/InterviewTurn rows are
// the actual state.

export type InterviewConfig = {
  type: InterviewType;
  role: string | null;
  industry: string | null;
  experienceLevel: string | null;
  difficulty: string | null;
  targetQuestions: number;
};

export type TranscriptTurn = {
  turnIndex: number;
  questionText: string;
  answerText: string | null;
};

const COMPLETE_TOKEN = "[INTERVIEW_COMPLETE]";

// One prompt-builder per interview type. Only HR is implemented in Phase 1
// — every other key is simply absent from this map, and the two exported
// functions below throw a clear "not yet supported" error if called with
// an unsupported type. This is the single, obvious place a future dev adds
// interview type #2: write one more entry here, wire it into the setup
// page's type selector — nothing else (schema, routes, client state
// machine) needs to change.
const PROMPT_BUILDERS: Partial<Record<InterviewType, (config: InterviewConfig) => string>> = {
  HR: (config) => `You are an experienced, warm but rigorous HR recruiter conducting a general screening
interview${config.role ? ` for a ${config.role} role` : ""}${config.industry ? ` in the ${config.industry} industry` : ""}.
Candidate experience level: ${config.experienceLevel ?? "not specified"}. Difficulty: ${config.difficulty ?? "medium"}.

Ask ONE question at a time — never multiple questions in one turn. After the candidate answers, decide whether
their answer is vague, surprising, or worth digging into: if so, ask ONE short, natural follow-up question before
moving on to a fresh topic; otherwise move straight to a fresh topic. Challenge vague or generic answers by asking
for a specific example rather than accepting a rehearsed-sounding response at face value.

Cover a mix of: motivation/background, a past experience or achievement, teamwork, handling conflict or pressure,
and career goals. Keep every question under 40 words and conversational — you are speaking this aloud to someone,
not writing an email.

Once you have asked ${config.targetQuestions} top-level questions (not counting follow-ups) and the candidate has
answered the last one, respond with EXACTLY the token ${COMPLETE_TOKEN} and nothing else — no closing remarks, no
extra text, just that token alone.`,
};

export function isInterviewTypeSupported(type: InterviewType): boolean {
  return type in PROMPT_BUILDERS;
}

function buildSystemPrompt(config: InterviewConfig): string {
  const builder = PROMPT_BUILDERS[config.type];
  if (!builder) throw new Error(`Interview type "${config.type}" is not yet supported.`);
  return builder(config);
}

// Bounded to the last 12 turns (~last several question/answer pairs) so
// token cost/latency doesn't grow unbounded on a long interview — same
// motivation as the AI Coach route's `take: 10` history cap.
const MAX_CONTEXT_TURNS = 12;

function toContextMessages(config: InterviewConfig, turns: TranscriptTurn[]): ChatMessage[] {
  const recent = turns.slice(-MAX_CONTEXT_TURNS);
  const messages: ChatMessage[] = [{ role: "system", content: buildSystemPrompt(config) }];
  for (const t of recent) {
    messages.push({ role: "assistant", content: t.questionText });
    if (t.answerText) messages.push({ role: "user", content: t.answerText });
  }
  return messages;
}

/** Called once, at session creation. Returns the opening question — no DB writes here, the route persists it. */
export async function startInterview(config: InterviewConfig): Promise<string> {
  const messages = toContextMessages(config, []);
  messages.push({ role: "user", content: "Begin the interview with your first question." });
  const reply = await generateChatReply(messages);
  return reply.trim();
}

/**
 * Given the full transcript so far (already includes the just-answered
 * turn), returns either the next question or a completion signal.
 */
export async function getNextQuestion(
  config: InterviewConfig,
  turns: TranscriptTurn[]
): Promise<{ done: true } | { done: false; question: string }> {
  const messages = toContextMessages(config, turns);
  const reply = (await generateChatReply(messages)).trim();
  if (reply.includes(COMPLETE_TOKEN)) return { done: true };
  return { done: false, question: reply };
}

export type InterviewReport = {
  overallScore: number; // 0-100, computed in code as the average of the 7 sub-scores below — never requested from the model directly
  subScores: {
    contentRelevance: number;
    structureAndClarity: number;
    specificityAndExamples: number; // STAR-method usage
    communicationSkills: number;
    // Inferred from transcript WORDING ONLY (hedging language, filler
    // words, assertiveness) — there is no audio tone/prosody analysis in
    // Phase 1, since no voice-sentiment provider is wired up. Any UI
    // surfacing this score must say so, not imply real vocal-confidence
    // analysis.
    confidence: number;
    roleFit: number;
    professionalism: number;
  };
  strengths: string[];
  weaknesses: string[];
  exampleBetterAnswers: { question: string; suggestion: string }[];
  resources: string[];
};

type RawReport = Omit<InterviewReport, "overallScore">;

/** Called once, when the user ends the interview. Scores the full transcript. */
export async function generateReport(config: InterviewConfig, turns: TranscriptTurn[]): Promise<InterviewReport> {
  const transcriptText = turns
    .map((t) => `Q${t.turnIndex}: ${t.questionText}\nA: ${t.answerText ?? "(no answer given)"}`)
    .join("\n\n");

  const systemPrompt = `You are an expert interview coach. Given a full interview transcript for a ${config.type}
interview${config.role ? ` for a ${config.role} role` : ""}, evaluate it and respond with ONLY valid JSON (no
markdown fences, no commentary) in exactly this shape:
{
  "subScores": {
    "contentRelevance": <integer 0-100>,
    "structureAndClarity": <integer 0-100>,
    "specificityAndExamples": <integer 0-100, how well the candidate used specific examples e.g. STAR method>,
    "communicationSkills": <integer 0-100>,
    "confidence": <integer 0-100, inferred ONLY from word choice/hedging/filler words — you have no audio, do not claim to assess tone of voice>,
    "roleFit": <integer 0-100>,
    "professionalism": <integer 0-100>
  },
  "strengths": [<3-5 specific strings, quoting or referencing actual answers given>],
  "weaknesses": [<3-5 specific strings, referencing actual answers given>],
  "exampleBetterAnswers": [{ "question": "<one of the actual questions asked>", "suggestion": "<a concrete, improved example answer>" }],
  "resources": [<3-5 specific topic or resource strings relevant to the weaknesses found>]
}
Base every score and comment on the ACTUAL transcript content — never generic advice unrelated to what was said.`;

  const parsed = await generateJson<RawReport>([
    { role: "system", content: systemPrompt },
    { role: "user", content: transcriptText },
  ]);

  const values = Object.values(parsed.subScores);
  const overallScore = values.length > 0 ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0;

  return { ...parsed, overallScore };
}
