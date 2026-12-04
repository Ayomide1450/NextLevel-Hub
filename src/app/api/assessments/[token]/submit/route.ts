import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";
import { applyRubricSuggestions, finalizeAttempt } from "@/lib/assessment-attempt";
import { resolveCompanySender, brandedCompanyName } from "@/lib/company-sender";
import { sendAssessmentReceivedEmail } from "@/lib/email";

const MESSAGES: Record<string, string> = {
  NOT_FOUND: "This assessment link isn't valid any more.",
  NOT_STARTED: "This assessment hasn't been started.",
  ALREADY_SUBMITTED: "This assessment has already been submitted.",
};

/**
 * Ends the attempt.
 *
 * Called when the candidate presses submit AND when their countdown hits
 * zero with the page still open — the same endpoint on purpose, because
 * `timedOut` is derived from the server's clock inside finalizeAttempt
 * rather than taken from the request. A client claiming it finished in time
 * must not be able to erase the RAN_OUT_OF_TIME flag, which is the one flag
 * that exists to help the candidate.
 *
 * The AI rubric pass and the confirmation email are both fired WITHOUT being
 * awaited. The candidate's work is already committed at that point, and
 * making them wait on a provider call — or worse, showing them a failure
 * after their answers were safely stored — would be the wrong trade in both
 * directions.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  if (!token || token.length < 32) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const limit = await checkRateLimit(`assessment-submit:${token}`, 20, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many attempts. Wait a moment." }, { status: 429 });
  }

  const result = await finalizeAttempt(token);
  if (!result.ok) {
    return NextResponse.json(
      { error: MESSAGES[result.reason] ?? "This assessment couldn't be submitted." },
      { status: result.reason === "NOT_FOUND" ? 404 : 409 }
    );
  }

  const assessment = await prisma.candidateAssessment.findUnique({
    where: { token },
    select: {
      id: true,
      invite: {
        select: {
          recruiterId: true,
          candidateName: true,
          candidateEmail: true,
          companyName: true,
          roleTitle: true,
        },
      },
    },
  });

  if (assessment) {
    void applyRubricSuggestions(assessment.id);

    void (async () => {
      try {
        const sender = await resolveCompanySender(assessment.invite.recruiterId);
        await sendAssessmentReceivedEmail(
          assessment.invite.candidateEmail,
          assessment.invite.candidateName,
          brandedCompanyName(sender, assessment.invite.companyName),
          assessment.invite.roleTitle,
          {
            timedOut: result.timedOut,
            replyToEmail: sender.replyTo,
            companyLogoUrl: sender.logoUrl,
          }
        );
      } catch (err) {
        logError("api/assessments:submit-confirmation", err);
      }
    })();
  }

  // The candidate is deliberately told NOTHING about their marks — not the
  // auto score, not a total, not a hint. Same rule as the interview
  // completion email: the result is the company's to communicate, and a
  // number here would pre-empt a decision nobody has made yet.
  return NextResponse.json({ ok: true, timedOut: result.timedOut });
}
