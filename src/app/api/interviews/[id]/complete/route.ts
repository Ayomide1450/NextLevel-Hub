import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeInterviewSession, actorRateLimitKey, interviewConfigFromSession } from "@/lib/interview-actor";
import { checkRateLimit } from "@/lib/rate-limit";
import { generateReport } from "@/lib/voice-interview-ai";
import { logError } from "@/lib/error-log";
import { notifyScreeningCompleted } from "@/lib/application-notify";
import { notifyInviteInterviewCompleted } from "@/lib/interview-invite-notify";
import { sendInterviewCompletedEmail } from "@/lib/email";
import { resolveCompanySender, brandedCompanyName } from "@/lib/company-sender";

export const maxDuration = 60;

// POST /api/interviews/[id]/complete — ends the session, either because
// /next signaled done:true, or the user clicked "End Interview" early.
// Scores the full transcript and writes the report. No usage gate here —
// the weekly free-tier slot is charged once, at session start (POST
// /api/interviews), not again on completion.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await authorizeInterviewSession(id);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const { actor } = access;

  // Re-read with the relations the two notification paths below need. The
  // authorization decision above is already made on the bare row, so this
  // is a plain fetch, not a second access check.
  //
  // `application`/`user` are only meaningful for a recruiter-requested
  // screening (see request-screening/route.ts); `invite`/`externalCandidate`
  // only for a company-referred interview (see interview-invite.ts). A
  // plain self-practice session has none of them set, so they all just go
  // unused for those — no extra branching needed.
  const session = await prisma.interviewSession.findUniqueOrThrow({
    where: { id },
    include: {
      application: { select: { opportunity: { select: { title: true } } } },
      user: { select: { name: true, email: true } },
      invite: { select: { id: true, recruiterId: true, roleTitle: true, candidateName: true, candidateEmail: true, companyName: true, targetQuestions: true } },
      externalCandidate: { select: { name: true, email: true } },
    },
  });
  if (session.status === "COMPLETED") {
    return NextResponse.json({ status: "COMPLETED", alreadyCompleted: true });
  }
  if (session.status !== "IN_PROGRESS") {
    return NextResponse.json({ error: "This interview has already ended." }, { status: 400 });
  }

  const { allowed } = await checkRateLimit(`interview-complete:${actorRateLimitKey(actor)}`, 5, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests too quickly — please slow down." }, { status: 429 });

  const turns = await prisma.interviewTurn.findMany({ where: { sessionId: id }, orderBy: { turnIndex: "asc" } });
  const answeredTurns = turns.filter((t) => t.answerText);
  if (answeredTurns.length === 0) {
    return NextResponse.json({ error: "Answer at least one question before ending the interview." }, { status: 400 });
  }

  try {
    const report = await generateReport(
      interviewConfigFromSession(session),
      answeredTurns.map((t) => ({ turnIndex: t.turnIndex, questionText: t.questionText, answerText: t.answerText }))
    );

    const claimed = await prisma.interviewSession.updateMany({
      where: { id, status: "IN_PROGRESS" },
      data: { status: "COMPLETED", completedAt: new Date(), report: report as object, overallScore: report.overallScore },
    });
    if (claimed.count === 0) {
      return NextResponse.json({ error: "This interview has already ended." }, { status: 400 });
    }

    // Closes the loop on a recruiter-requested screening — without this the
    // recruiter who requested it has no signal it's done short of manually
    // reopening the applicant's card later (see notifyScreeningRequested's
    // own comment for the request-side half of this).
    if (session.requestedByRecruiterId && session.application && session.user) {
      notifyScreeningCompleted(
        session.requestedByRecruiterId,
        session.user.name || session.user.email,
        session.application.opportunity.title,
        session.applicationId!
      ).catch(() => {});
    }

    // The company-referred equivalent: flipping the invite to COMPLETED is
    // what stops the link working a second time, and is also the only
    // signal the inviting company gets that a report is ready — they're
    // not watching this app, they sent an email and walked away.
    if (session.invite) {
      const invite = session.invite;
      try {
        await prisma.interviewInvite.update({
          where: { id: invite.id },
          data: { status: "COMPLETED" },
        });
      } catch (err) {
        console.error("Interview invite completion update failed:", err);
        logError("api/interviews/complete invite", err);
      }

      notifyInviteInterviewCompleted({
        recruiterId: invite.recruiterId,
        inviteId: invite.id,
        candidateName: session.externalCandidate?.name ?? invite.candidateName,
        roleTitle: invite.roleTitle,
        overallScore: report.overallScore,
      }).catch(() => {});

      // And the candidate's side of the loop. Fire-and-forget: a failed
      // confirmation email must never undo a completed interview or lose
      // the report that was just generated.
      void (async () => {
        const sender = await resolveCompanySender(invite.recruiterId).catch(() => null);
        // A live interview they have ALREADY booked, if any. Without this the
        // email read as "your Saturday interview has been recorded and is
        // under review" to a candidate holding a Saturday booking — two
        // interviews exist at that moment, and a message naming only one of
        // them gets read as being about the other.
        const booked = await prisma.finalInterview
          .findFirst({
            where: { inviteId: invite.id, status: "SCHEDULED", scheduledAt: { not: null } },
            orderBy: { scheduledAt: "asc" },
            select: { scheduledAt: true },
          })
          .catch(() => null);
        await sendInterviewCompletedEmail(
          session.externalCandidate?.email ?? invite.candidateEmail,
          session.externalCandidate?.name ?? invite.candidateName,
          brandedCompanyName(sender ?? { companyName: null }, invite.companyName),
          invite.roleTitle,
          {
            replyToEmail: sender?.replyTo ?? null,
            scheduledFinalInterviewAt: booked?.scheduledAt ?? null,
            // So "finished" and "ended early" stop sending the same message.
            answeredCount: answeredTurns.length,
            targetQuestions: invite.targetQuestions,
          }
        );
      })().catch(() => {});
    }

    return NextResponse.json({ status: "COMPLETED", overallScore: report.overallScore });
  } catch (err) {
    console.error("Voice interview report generation error:", err);
    logError("api/interviews/complete", err);
    return NextResponse.json({ error: "Couldn't generate your report. Please try again." }, { status: 502 });
  }
}
