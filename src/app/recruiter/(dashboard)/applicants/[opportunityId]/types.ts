import type { InterviewReport } from "@/lib/voice-interview-ai";

// Shared between KanbanBoard and ApplicantListView — both render the same
// serialized shape the page builds, just in different layouts.
export type Application = {
  id: string; name: string; email: string; gender: string | null; status: string; recruiterNotes: string | null;
  interviewRound: number; interviewScheduledAt: string | null; interviewConfirmedAt: string | null; interviewScore: number | null;
  screeningAnswers: { question: string; answer: string }[];
  skillMatch: { matchedSkills: string[]; totalSkills: number; percentage: number };
  matchScore: number | null;
  aiFitSummary: { strengths: string; concerns: string; recommendedNextStep: string } | null;
  tags: string[];
  viewedAt: string | null;
  withdrawnAt: string | null;
  currentOffer: { status: string; amount: number | null; currency: string | null; period: string | null } | null;
  screening: { id: string; status: string; overallScore: number | null; report: InterviewReport | null } | null;
  assessment: {
    id: string; status: string;
    score: number | null; autoScore: number | null; maxScore: number | null;
    submittedAt: string | null; dueAt: string | null;
  } | null;
};
