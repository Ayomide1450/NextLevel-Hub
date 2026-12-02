import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getApplicantAccess, canManageApplicantsOf } from "@/lib/recruiter-applicant-access";
import { isSpeechToTextConfigured } from "@/lib/speech-to-text";
import { startInterview } from "@/lib/voice-interview-ai";
import { sendScreeningInterviewInviteEmail } from "@/lib/email";
import { notifyScreeningRequested } from "@/lib/application-notify";
import { logError } from "@/lib/error-log";
import { checkRateLimit } from "@/lib/rate-limit";

export const maxDuration = 60;

// POST /api/recruiter/applications/[id]/request-screening
// Recruiter-facing entry point into the existing AI Voice Interview engine
// (src/lib/voice-interview-ai.ts) — previously candidate-only self-practice,
// invisible to recruiters entirely. Deliberately does NOT touch
// getUsageStatus/recordUsage for VOICE_INTERVIEW: a recruiter-requested
// screening shouldn't consume the candidate's own free weekly self-practice
// slot. The resulting session's userId is still the candidate's — the
// entire existing candidate-side interview-taking flow (auth, pages) works
// completely unmodified, it just also gets read back on the applicant's
// card via applicationId.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({
    where: { id },
    include: {
      opportunity: { select: { title: true, organization: true, submittedBy: true, description: true } },
      user: { select: { name: true, email: true } },
      screeningSessions: { where: { status: "IN_PROGRESS" }, select: { id: true } },
    },
  });
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const access = await getApplicantAccess(recruiterId);
  if (!canManageApplicantsOf(application.opportunity.submittedBy, access)) {
    return NextResponse.json({ error: "Forbidden — you can only manage applicants for postings in your workspace." }, { status: 403 });
  }
  if (application.screeningSessions.length > 0) {
    return NextResponse.json({ error: "A screening interview is already pending for this candidate." }, { status: 400 });
  }

  const { allowed, retryAfterMs } = await checkRateLimit(`app-request-screening:${recruiterId}`, 10, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're requesting screenings too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  if (!isSpeechToTextConfigured()) {
    return NextResponse.json({ error: "AI screening interviews aren't configured yet (missing GROQ_API_KEY)." }, { status: 501 });
  }

  const config = {
    type: "CUSTOM_FROM_JD" as const,
    role: application.opportunity.title.slice(0, 200),
    industry: null,
    experienceLevel: null,
    difficulty: null,
    targetQuestions: 6,
    jobDescription: application.opportunity.description,
  };

  try {
    const openingQuestion = await startInterview(config);

    const interviewSession = await prisma.interviewSession.create({
      data: {
        userId: application.userId,
        applicationId: application.id,
        requestedByRecruiterId: recruiterId,
        type: config.type,
        role: config.role,
        jobDescription: config.jobDescription,
        targetQuestions: config.targetQuestions,
        turns: { create: { turnIndex: 0, questionText: openingQuestion } },
      },
    });

    const appUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";
    sendScreeningInterviewInviteEmail(
      application.user.email,
      application.user.name || "there",
      application.opportunity.title,
      application.opportunity.organization,
      `${appUrl}/app/interviews/${interviewSession.id}`
    ).catch(() => {});
    notifyScreeningRequested(application.userId, application.opportunity.organization, application.opportunity.title, application.id);

    return NextResponse.json({ id: interviewSession.id }, { status: 201 });
  } catch (err) {
    console.error("Screening interview request error:", err);
    logError("api/recruiter/applications/[id]/request-screening", err);
    return NextResponse.json({ error: "Couldn't start the screening interview. Please try again." }, { status: 502 });
  }
}
