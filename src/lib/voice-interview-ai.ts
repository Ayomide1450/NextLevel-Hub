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
  // Only set for CUSTOM_FROM_JD (company-referred interviews, see
  // InterviewInvite in schema.prisma) — the pasted job description that IS
  // the subject matter for that interview type. Optional so every existing
  // caller that builds a config from an InterviewSession row keeps
  // compiling unchanged.
  jobDescription?: string | null;
};

// Hard cap on how much pasted JD text reaches the model. A job description
// is the one caller-supplied free-text field here that an admin/recruiter
// can make arbitrarily long, and it's re-sent on EVERY turn of the
// interview (buildSystemPrompt runs per call — see toContextMessages), so
// an unbounded paste would multiply token cost by the number of questions.
// ~6k characters is a very long JD and still leaves ample room for the
// transcript inside a normal context window.
const MAX_JD_CHARS = 6000;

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

Ask EXACTLY ${config.targetQuestions} questions in total for this interview, including any follow-ups. Ask ONE
question at a time — never multiple questions in one turn. After an answer, you may ask ONE short follow-up only when
it is genuinely needed to get a specific example, and that follow-up counts toward the ${config.targetQuestions}-question
limit. Never exceed that limit. Challenge vague or generic answers by asking for a specific example rather than
accepting a rehearsed-sounding response at face value.

Cover a mix of: motivation/background, a past experience or achievement, teamwork, handling conflict or pressure,
and career goals. Keep every question under 40 words and conversational — you are speaking this aloud to someone,
not writing an email.

Once question ${config.targetQuestions} has been answered, respond with EXACTLY the token ${COMPLETE_TOKEN} and
nothing else — no closing remarks, no extra text, just that token alone.`,

  // Added for company-referred interviews (InterviewInvite): a hiring
  // company that recruits off-platform sends a candidate here to be
  // screened against one specific role, described only by the JD they
  // pasted. The JD is the entire source of truth for what to ask — there
  // is no Opportunity row, no application, and no resume on file for these
  // candidates.
  CUSTOM_FROM_JD: (config) => `You are an experienced hiring interviewer conducting a REAL screening interview on behalf of
${config.industry ? `a company in the ${config.industry} industry` : "a hiring company"} for the role of ${config.role ?? "the role described below"}.
Candidate experience level: ${config.experienceLevel ?? "not specified"}. Difficulty: ${config.difficulty ?? "medium"}.

This is the job description you are hiring against:
"""
${(config.jobDescription ?? "").slice(0, MAX_JD_CHARS)}
"""

Derive every question from THAT job description — the actual responsibilities, required skills, and seniority it
describes. Probe whether this specific candidate can do this specific job. Do not ask generic questions that would
suit any role, and do not ask about requirements the description doesn't mention.

Ask EXACTLY ${config.targetQuestions} questions in total for this interview, including any follow-ups. Ask ONE
question at a time — never multiple questions in one turn. After an answer, you may ask ONE short follow-up only when
it is genuinely needed to get a specific example, and that follow-up counts toward the ${config.targetQuestions}-question
limit. Never exceed that limit. Challenge vague or generic answers by asking for a specific example rather than
accepting a rehearsed-sounding response at face value.

The candidate cannot see the job description and did not necessarily apply through a job posting — a company
approached them directly. So when a question depends on a specific requirement, state that requirement in the
question itself rather than assuming they already know it.

Keep every question under 40 words and conversational — you are speaking this aloud to someone, not writing an email.
Never state or imply a hiring decision, a score, or how they are doing: you are gathering answers, not giving feedback.

Once question ${config.targetQuestions} has been answered, respond with EXACTLY the token ${COMPLETE_TOKEN} and
nothing else — no closing remarks, no extra text, just that token alone.`,
};

export function isInterviewTypeSupported(type: InterviewType): boolean {
  return type in PROMPT_BUILDERS;
}

/**
 * The system prompt for one interview configuration.
 *
 * Exported because the realtime path (src/lib/realtime-interview.ts) needs
 * the exact same prompt: a candidate must get the same interview whether
 * they land on the streaming conversation or fall back to the turn-based
 * one. Forking it would mean the CUSTOM_FROM_JD rules — derive every
 * question from the JD, never assume the candidate has read it — silently
 * diverge between the two, and only on the path nobody is looking at.
 */
export function buildInterviewSystemPrompt(config: InterviewConfig): string {
  const builder = PROMPT_BUILDERS[config.type];
  if (!builder) throw new Error(`Interview type "${config.type}" is not yet supported.`);
  return builder(config);
}

// Internal alias kept so the call sites below read unchanged.
const buildSystemPrompt = buildInterviewSystemPrompt;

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

export function countAnsweredTurns(turns: TranscriptTurn[]): number {
  return turns.filter((t) => Boolean(t.answerText)).length;
}

export function hasReachedQuestionCap(turns: TranscriptTurn[], targetQuestions: number): boolean {
  const cap = Number.isFinite(targetQuestions) ? Math.max(0, Math.floor(targetQuestions)) : 6;
  return countAnsweredTurns(turns) >= cap;
}

export function findPendingTurn(turns: TranscriptTurn[], afterTurnIndex: number): TranscriptTurn | undefined {
  return turns.find((t) => t.turnIndex > afterTurnIndex && !t.answerText);
}

export function nextTurnIndexAfter(turns: TranscriptTurn[]): number {
  return turns.reduce((max, t) => Math.max(max, t.turnIndex), -1) + 1;
}

export type InterviewSubScores = {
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

export type InterviewReport = {
  overallScore: number; // 0-100, computed in code as the average of the sub-scores actually returned — never requested from the model directly
  // Partial on purpose: a dimension the model omits is ABSENT, never 0. A 0
  // here means "scored, and scored badly", so defaulting a missing key to 0
  // both drags the average down by a seventh per omission and renders an
  // empty bar that reads as a real judgement on the candidate. Consumers
  // must iterate the keys actually present (or say "not scored") rather
  // than assume all seven.
  subScores: Partial<InterviewSubScores>;
  strengths: string[];
  weaknesses: string[];
  exampleBetterAnswers: { question: string; suggestion: string }[];
  resources: string[];
};

type RawReport = Omit<InterviewReport, "overallScore">;

/** Called once, when the user ends the interview. Scores the full transcript. */
export async function generateReport(config: InterviewConfig, turns: TranscriptTurn[]): Promise<InterviewReport> {
  const transcriptText = turns
    .map((t) => `Q${t.turnIndex + 1}: ${t.questionText}\nA: ${t.answerText ?? "(no answer given)"}`)
    .join("\n\n");

  // For a company-referred interview the JD is what "roleFit" is measured
  // AGAINST — without it the model would be scoring fit against its own
  // guess at what the job title means, which is exactly the kind of
  // invented fact the rest of this pipeline is careful to avoid.
  const jdSection =
    config.type === "CUSTOM_FROM_JD" && config.jobDescription
      ? `\n\nThe candidate was interviewed against this job description. Score "roleFit" strictly against it, and
reference its actual requirements in strengths/weaknesses:\n"""\n${config.jobDescription.slice(0, MAX_JD_CHARS)}\n"""`
      : "";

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
Base every score and comment on the ACTUAL transcript content — never generic advice unrelated to what was said.${jdSection}`;

  const parsed = (await generateJson<Partial<RawReport>>([
    { role: "system", content: systemPrompt },
    { role: "user", content: transcriptText },
  ])) ?? {};

  const rawScores = parsed.subScores ?? ({} as Partial<InterviewSubScores>);
  const scoreKeys: (keyof InterviewSubScores)[] = [
    "contentRelevance",
    "structureAndClarity",
    "specificityAndExamples",
    "communicationSkills",
    "confidence",
    "roleFit",
    "professionalism",
  ];
  const subScores: Partial<InterviewSubScores> = {};
  for (const key of scoreKeys) {
    // Typed as number, but this is unvalidated model output — an empty
    // string would otherwise coerce to a real-looking 0.
    const raw: unknown = rawScores[key];
    if (raw === null || raw === undefined || raw === "") continue;
    const value = Number(raw);
    // Left out entirely when the model omitted it or sent something
    // non-numeric — see the Partial note on InterviewReport.subScores.
    if (!Number.isFinite(value)) continue;
    subScores[key] = Math.min(100, Math.max(0, Math.round(value)));
  }

  const values = Object.values(subScores);
  const overallScore = values.length > 0 ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0;
  const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
  const examples = Array.isArray(parsed.exampleBetterAnswers)
    ? parsed.exampleBetterAnswers.filter(
        (item): item is { question: string; suggestion: string } =>
          Boolean(item) && typeof item.question === "string" && typeof item.suggestion === "string"
      )
    : [];

  return {
    subScores,
    strengths: strings(parsed.strengths),
    weaknesses: strings(parsed.weaknesses),
    exampleBetterAnswers: examples,
    resources: strings(parsed.resources),
    overallScore,
  };
}
