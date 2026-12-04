import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { getInterviewAnswerVideoSignedUrl } from "@/lib/supabase";
import { summarizeIntegrity } from "@/lib/interview-integrity";
import { sendCompanyInterviewInviteEmail, sendCandidateStageUpdateEmail } from "@/lib/email";
import type { CandidateNotifiableStage } from "@/lib/email";
import { resolveCompanySender, brandedCompanyName } from "@/lib/company-sender";
import { logError } from "@/lib/error-log";
import { getTeamContext } from "@/lib/recruiter-team";
import {
  archiveInterviewSession,
  restoreInterviewSession,
  deleteInterviewSession,
} from "@/lib/interview-deletion";
import {
  isInterviewStage,
  canMoveToStage,
  interviewStageLabel,
  allowedStageTransitions,
} from "@/lib/interview-stage";
import { recordInviteEvent, resolveActorName } from "@/lib/interview-invite-events";
import { effectiveInviteStatus } from "@/lib/interview-invite-views";
import { listDeliveriesForCandidate } from "@/lib/email-delivery";
import {
  generateInviteCode,
  hashInviteCode,
  inviteExpiryFromNow,
  isInviteUsable,
  generateInviteToken,
} from "@/lib/interview-invite";

export const maxDuration = 30;

// Every stage can now be emailed about, not just the four decision points.
// The earlier restriction assumed Shortlisted/Assessment/Reference check were
// internal bookkeeping — but a candidate waiting to hear anything at all
// doesn't experience "you've been shortlisted" as noise, and the recruiter is
// opting in per move anyway, so the judgement about what's worth sending
// belongs to them rather than to this list.
//
// "AI interview" is the sole exclusion: it's the stage every candidate starts
// at, so there is no move TO it worth announcing, and allowedStageTransitions
// already stops it being a destination once the interview is sat.
const NOTIFIABLE_STAGES: CandidateNotifiableStage[] = [
  "SHORTLISTED",
  "ASSESSMENT",
  "FINAL_INTERVIEW",
  "REFERENCE_CHECK",
  "OFFER",
  "ACCEPTED",
  "REJECTED",
];

function isNotifiableStage(stage: string): stage is CandidateNotifiableStage {
  return (NOTIFIABLE_STAGES as readonly string[]).includes(stage);
}

/**
 * Loads an invite and confirms it belongs to the calling recruiter.
 * 404 rather than 403 on someone else's invite — a cuid is guessable-
 * adjacent enough that confirming existence is a free oracle, matching what
 * the interview routes do.
 */
async function loadOwnInvite(inviteId: string, recruiterId: string) {
  const invite = await prisma.interviewInvite.findUnique({ where: { id: inviteId } });
  if (!invite) return null;
  // Team-aware: a colleague in the same workspace may open the report.
  // Anyone outside it still gets a 404, so this widens access to exactly
  // the people the owner invited and nobody else.
  const team = await getTeamContext(recruiterId);
  if (!team.visibleRecruiterIds.includes(invite.recruiterId)) return null;
  return { invite, canInviteCandidates: team.canInviteCandidates };
}

// GET /api/recruiter/interview-invites/[id] — the full report the company
// actually came for: scores, transcript, a signed URL per answer video, and
// the integrity flags.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const loaded = await loadOwnInvite(id, recruiterId);
  if (!loaded) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { invite, canInviteCandidates } = loaded;

  const session = invite.sessionId
    ? await prisma.interviewSession.findUnique({
        where: { id: invite.sessionId },
        include: { turns: { orderBy: { turnIndex: "asc" } } },
      })
    : null;

  // Signed fresh on every read with a 1-hour TTL, never stored — same
  // treatment as resumes and application documents. These are recordings of
  // someone's face, so a long-lived or guessable URL that outlives the
  // hiring process isn't acceptable.
  const turns = session
    ? await Promise.all(
        session.turns.map(async (turn) => ({
          turnIndex: turn.turnIndex,
          questionText: turn.questionText,
          answerText: turn.answerText,
          videoDurationMs: turn.videoDurationMs,
          videoUrl: turn.videoPath ? await getInterviewAnswerVideoSignedUrl(turn.videoPath) : null,
        }))
      )
    : [];

  // Only computed for a finished interview. Mid-interview counters are a
  // partial picture, and a recruiter watching flags accumulate live would
  // be judging someone on an incomplete signal.
  const integrity =
    session?.status === "COMPLETED"
      ? summarizeIntegrity(
          session.turns.map((t) => ({
            turnIndex: t.turnIndex,
            tabSwitchCount: t.tabSwitchCount,
            pasteCount: t.pasteCount,
            noFaceMs: t.noFaceMs,
            multiFaceMs: t.multiFaceMs,
            faceMonitoringSupported: t.faceMonitoringSupported,
            hasVideo: Boolean(t.videoPath),
            // Feeds the SHORT_ANSWER flag — a two-second answer is far more
            // likely a microphone fault than a weak candidate.
            answerText: t.answerText,
            videoDurationMs: t.videoDurationMs,
          }))
        )
      : null;

  // The session is the authority on whether the interview happened — the
  // invite row is bookkeeping, and the write that flips it is allowed to fail
  // silently (see effectiveInviteStatus). Reading the raw column here showed
  // a finished interview as "Expired" and, worse, left Resend enabled on it:
  // the recruiter resent, the candidate opened the fresh email, and the link
  // told them their interview was already complete and under review.
  const displayStatus = effectiveInviteStatus({ ...invite, session }, new Date());
  const canResend = displayStatus !== "COMPLETED" && displayStatus !== "REVOKED";
  // A retake needs a finished interview to retake, and a row that still
  // exists. Deliberately NOT gated on stage: re-interviewing somebody you
  // rejected is a coherent thing to want, and the pipeline lets every other
  // move go backwards for the same reason.
  const canRetake = session?.status === "COMPLETED" && !invite.deletedAt;

  // Resolved rather than read off the row, so the name on this page is the
  // name the candidate's emails actually carry. Older invites minted from a
  // job application were stamped with the posting's free-text organisation,
  // and a panel showing that while the email says something else is how the
  // mismatch stayed invisible until a candidate was already contacted.
  const displaySender = await resolveCompanySender(invite.recruiterId);

  return NextResponse.json({
    canInviteCandidates,
    canResend,
    canRetake,
    invite: {
      id: invite.id,
      candidateName: invite.candidateName,
      candidateEmail: invite.candidateEmail,
      candidatePhone: invite.candidatePhone,
      roleTitle: invite.roleTitle,
      jobDescription: invite.jobDescription,
      companyName: brandedCompanyName(displaySender, invite.companyName),
      targetQuestions: invite.targetQuestions,
      difficulty: invite.difficulty,
      experienceLevel: invite.experienceLevel,
      createdAt: invite.createdAt,
      emailSentAt: invite.emailSentAt,
      startedAt: invite.startedAt,
      expiresAt: invite.expiresAt,
      status: displayStatus,
      stage: invite.stage,
      stageUpdatedAt: invite.stageUpdatedAt,
      deletedAt: invite.deletedAt,
      // Never the token or codeHash: possession of those is what lets
      // someone SIT this interview, and the recruiter must not be able to
      // sit their own candidate's.
    },
    // Who did what, newest first. A shared workspace needs this to answer
    // "who rejected her?" — see InterviewInviteEvent in schema.prisma.
    events: await prisma.interviewInviteEvent.findMany({
      where: { inviteId: id },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, type: true, actorType: true, actorName: true, message: true, createdAt: true },
    }),
    // What this candidate can actually be moved to from here.
    allowedStages: allowedStageTransitions(invite.stage, session?.status === "COMPLETED"),
    // The human interview round, if one has been arranged. Only the live one
    // — a cancelled offer is history, and rendering it beside a current one
    // would have the recruiter reading two different sets of times.
    //
    // `candidateTimeZone` is surfaced deliberately: the recruiter needs to
    // see the appointment as the candidate understood it, not only as the
    // server stored it.
    finalInterview: await prisma.finalInterview.findFirst({
      where: {
        inviteId: id,
        status: { in: ["AWAITING_CANDIDATE", "SCHEDULED", "COMPLETED", "NO_SHOW"] },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        format: true,
        durationMins: true,
        scheduledAt: true,
        candidateTimeZone: true,
        interviewerName: true,
        locationNote: true,
        // The company's OWN meeting link — safe to hand back, because they
        // supplied it. It is shown in full on the panel so the interviewer
        // can copy it or put it in their calendar, instead of clicking a
        // button here that only resolves to the same address.
        //
        // `roomUrl` (the built-in room) stays withheld: reading it is what
        // creates it, and the Join button exists to do that at the right
        // moment.
        meetingUrl: true,
        // Never the token: possession of it is what lets somebody JOIN this
        // interview as the candidate, the same reason the invite token is
        // withheld above.
        slots: {
          orderBy: { startsAt: "asc" },
          select: { id: true, startsAt: true, endsAt: true, status: true },
        },
      },
    }),
    // Problems the candidate reported while sitting this interview, oldest
    // first so they read in the order they happened. Rendered next to the
    // score on purpose: a low score from someone who couldn't hear two of
    // the questions is not a low score, and the integrity flags are actively
    // misleading without this context.
    issueReports: session
      ? await prisma.interviewIssueReport.findMany({
          where: { sessionId: session.id },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            category: true,
            message: true,
            turnIndex: true,
            acknowledgedAt: true,
            acknowledgedBy: true,
            createdAt: true,
          },
        })
      : [],
    // Did the candidate actually receive what was sent? See EmailLog's
    // deliveryStatus — null means no provider webhook has arrived, which is
    // "not confirmed", not "not delivered".
    deliveries: await listDeliveriesForCandidate(invite.candidateEmail),
    session: session
      ? {
          id: session.id,
          status: session.status,
          startedAt: session.startedAt,
          completedAt: session.completedAt,
          overallScore: session.overallScore,
          report: session.report,
          // Realtime interviews produce ONE continuous recording instead of
          // per-turn clips — a conversation has no answer boundaries to
          // slice on. Signed fresh on read like every other interview video.
          recordingUrl: session.recordingPath
            ? await getInterviewAnswerVideoSignedUrl(session.recordingPath)
            : null,
          recordingDurationMs: session.recordingDurationMs,
        }
      : null,
    turns,
    integrity,
  });
}

// POST /api/recruiter/interview-invites/[id] —
// { action: "resend" | "revoke" | "delete" | "retake" | ... }
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const loaded = await loadOwnInvite(id, recruiterId);
  if (!loaded) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { invite, canInviteCandidates } = loaded;

  const body = await request.json().catch(() => ({}));
  const action = body.action;
  if (!canInviteCandidates) {
    return NextResponse.json(
      { error: "Your team access is view-only — ask the workspace owner for full access to manage invites." },
      { status: 403 }
    );
  }

  // Marks a candidate-reported problem as seen. Not a resolution and not a
  // reply — there's no channel back to a candidate who has no account here —
  // it only clears the outstanding marker so the team knows someone looked.
  if (action === "acknowledge-issue") {
    const reportId = typeof body.reportId === "string" ? body.reportId : "";
    if (!reportId) return NextResponse.json({ error: "reportId is required." }, { status: 400 });
    if (!invite.sessionId) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const actorName = await resolveActorName(recruiterId);
    // Scoped to THIS invite's session in the where clause, not just by id:
    // without it, a recruiter holding any invite they can see could
    // acknowledge a report belonging to another company's candidate.
    const updated = await prisma.interviewIssueReport.updateMany({
      where: { id: reportId, sessionId: invite.sessionId, acknowledgedAt: null },
      data: { acknowledgedAt: new Date(), acknowledgedBy: actorName },
    });
    if (updated.count === 0) {
      return NextResponse.json({ error: "That report was already acknowledged, or doesn't exist." }, { status: 404 });
    }
    return NextResponse.json({ acknowledged: true });
  }

  // Moves a submitted interview into the Deleted view. Reversible by design
  // — everything is kept, see archiveInterviewSession.
  if (action === "delete") {
    if (!invite.sessionId) {
      return NextResponse.json({ error: "This invite has no interview to delete." }, { status: 400 });
    }
    const session = await prisma.interviewSession.findUnique({
      where: { id: invite.sessionId },
      select: { status: true },
    });
    if (!session || session.status !== "COMPLETED") {
      return NextResponse.json({ error: "Only a submitted interview can be deleted. Revoke the invite instead." }, { status: 400 });
    }
    const deleted = await archiveInterviewSession(invite.sessionId, recruiterId);
    if (!deleted) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const deleteActor = await resolveActorName(recruiterId);
    await recordInviteEvent({
      inviteId: id,
      type: "DELETED",
      actorType: "RECRUITER",
      actorId: recruiterId,
      actorName: deleteActor,
      message: `${deleteActor} deleted this interview`,
    });
    return NextResponse.json({ deleted: true });
  }

  if (action === "restore") {
    if (!invite.sessionId) return NextResponse.json({ error: "There's nothing to restore." }, { status: 400 });
    const restored = await restoreInterviewSession(invite.sessionId);
    if (!restored) {
      return NextResponse.json(
        { error: "This interview can't be restored — it was permanently deleted." },
        { status: 400 }
      );
    }
    const restoreActor = await resolveActorName(recruiterId);
    await recordInviteEvent({
      inviteId: id,
      type: "RESTORED",
      actorType: "RECRUITER",
      actorId: recruiterId,
      actorName: restoreActor,
      message: `${restoreActor} restored this interview`,
    });
    return NextResponse.json({ restored: true });
  }

  // The irreversible one: drops the recordings, the transcript and the
  // report for good. Only reachable from the Deleted view, so it's always a
  // second, deliberate decision rather than one misclick.
  if (action === "delete-permanently") {
    if (!invite.sessionId) {
      return NextResponse.json({ error: "This invite has no interview to delete." }, { status: 400 });
    }
    // The two-step contract is "archive first, then purge", so this can't be
    // one misclick from the active list. But an interview archived before
    // invites carried deletedAt only has the session's DELETED status — those
    // still appear in the Deleted view, so judging on invite.deletedAt alone
    // made "Delete permanently" look broken for them.
    const purgeTarget = await prisma.interviewSession.findUnique({
      where: { id: invite.sessionId },
      select: { status: true },
    });
    const alreadyArchived = Boolean(invite.deletedAt) || purgeTarget?.status === "DELETED";
    if (!alreadyArchived) {
      return NextResponse.json({ error: "Delete this interview first, then delete it permanently." }, { status: 400 });
    }
    const purged = await deleteInterviewSession(invite.sessionId);
    if (!purged) return NextResponse.json({ error: "This interview was already permanently deleted." }, { status: 400 });
    const purgeActor = await resolveActorName(recruiterId);
    await recordInviteEvent({
      inviteId: id,
      type: "PURGED",
      actorType: "RECRUITER",
      actorId: recruiterId,
      actorName: purgeActor,
      message: `${purgeActor} permanently deleted this interview's recordings, transcript and report`,
    });
    return NextResponse.json({ purged: true });
  }

  // Where the candidate sits in the company's own process after the report.
  // These candidates have no Application row, so this is the only place a
  // decision about them can live — see src/lib/interview-stage.ts.
  if (action === "set-stage") {
    if (!isInterviewStage(body.stage)) {
      return NextResponse.json({ error: "That isn't a stage you can move a candidate to." }, { status: 400 });
    }
    if (invite.deletedAt) {
      return NextResponse.json({ error: "Restore this interview before changing its stage." }, { status: 400 });
    }

    // "AI interview" describes something the candidate DID, not a decision
    // the company made, so it stops being a destination once they've sat it
    // — picking it would mark a finished interview as not-yet-done, and
    // nothing behind the option would re-run or re-invite anything. Enforced
    // here and not only in the dropdown, so a stale page can't do it either.
    const interviewed = Boolean(
      invite.sessionId &&
        (await prisma.interviewSession.findUnique({
          where: { id: invite.sessionId },
          select: { status: true },
        }))?.status === "COMPLETED"
    );
    if (!canMoveToStage(invite.stage, body.stage, interviewed)) {
      return NextResponse.json(
        { error: `${invite.candidateName} has already completed the AI interview — you can't move them back to it.` },
        { status: 400 }
      );
    }

    const updated = await prisma.interviewInvite.update({
      where: { id },
      data: { stage: body.stage, stageUpdatedAt: new Date(), stageUpdatedBy: recruiterId },
      select: { stage: true, stageUpdatedAt: true },
    });

    // Strictly opt-in. The stage change itself is internal bookkeeping; the
    // candidate only hears about it if the recruiter asks for that, because
    // an unexpected automated rejection from a platform they were never told
    // about lands badly and plenty of companies would rather word it
    // themselves.
    const actorName = await resolveActorName(recruiterId);
    // Recorded whether or not the candidate is emailed: the internal move is
    // the thing the team needs to be accountable for.
    await recordInviteEvent({
      inviteId: id,
      type: "STAGE_CHANGED",
      actorType: "RECRUITER",
      actorId: recruiterId,
      actorName,
      message: `${actorName} moved ${invite.candidateName} from ${interviewStageLabel(invite.stage)} to ${interviewStageLabel(body.stage)}`,
    });

    let notified = false;
    if (body.notifyCandidate === true && isNotifiableStage(body.stage)) {
      const message = typeof body.candidateMessage === "string" ? body.candidateMessage.slice(0, 2000) : null;
      const sender = await resolveCompanySender(invite.recruiterId);
      // Awaited, not fire-and-forget: the recruiter explicitly asked for
      // this to be sent, so "did it send?" is part of the answer. A failure
      // never rolls back the stage change — the move is still correct, it
      // just didn't reach the candidate, and the UI says so.
      const sent = await sendCandidateStageUpdateEmail(
        invite.candidateEmail,
        invite.candidateName,
        brandedCompanyName(sender, invite.companyName),
        invite.roleTitle,
        body.stage,
        sender.replyTo,
        message,
        sender.logoUrl
      ).catch((err) => {
        logError("api/recruiter/interview-invites stage email", err);
        return { success: false };
      });
      notified = sent.success;

      await recordInviteEvent({
        inviteId: id,
        type: "CANDIDATE_EMAILED",
        actorType: "RECRUITER",
        actorId: recruiterId,
        actorName,
        message: notified
          ? `${actorName} emailed ${invite.candidateName} about this${message ? " (with a note)" : ""}`
          : `${actorName} tried to email ${invite.candidateName}, but the message failed to send`,
      });
    }

    return NextResponse.json({ ...updated, notified });
  }

  if (action === "revoke") {
    if (invite.status === "COMPLETED") {
      return NextResponse.json({ error: "This interview is already complete — there's nothing to revoke." }, { status: 400 });
    }
    await prisma.interviewInvite.update({ where: { id }, data: { status: "REVOKED" } });
    const revokeActor = await resolveActorName(recruiterId);
    await recordInviteEvent({
      inviteId: id,
      type: "INVITE_REVOKED",
      actorType: "RECRUITER",
      actorId: recruiterId,
      actorName: revokeActor,
      message: `${revokeActor} revoked ${invite.candidateName}'s invite`,
    });
    // The candidate's existing cookie keeps resolving, but
    // authorizeInterviewSession re-checks isInviteUsable on every single
    // request, so a revoke takes effect on their very next action rather
    // than whenever their session happens to expire.
    return NextResponse.json({ status: "REVOKED" });
  }

  /**
   * "Let them retake" — a second sitting of the same interview.
   *
   * This existed only as an undiscoverable two-step before: delete the
   * interview, then invite the candidate again (which works, because the
   * duplicate guard deliberately ignores deleted invites). That route costs
   * the recruiter the existing report to grant a retake, which is the wrong
   * price — the first attempt is exactly the evidence you want to keep when
   * the reason for the retake is "the questions never played".
   *
   * So a retake creates a NEW invite rather than resetting the old one. The
   * finished row keeps its session, report, scores and recordings; the fresh
   * row carries the same role, JD and settings, with its own token, code and
   * 48-hour window. Both get an event, because two interviews for one person
   * and one role is otherwise an inexplicable duplicate to whoever reads it
   * next.
   *
   * Resetting the old session in place was the alternative and is worse: it
   * would destroy a report a candidate might contest, and `InterviewSession`
   * is the authority the whole pipeline now reads (see effectiveInviteStatus),
   * so half-rewinding one is how a row ends up in two states at once.
   */
  if (action === "retake") {
    if (invite.deletedAt) {
      return NextResponse.json(
        { error: "Restore this interview before granting a retake." },
        { status: 400 }
      );
    }
    if (!invite.sessionId) {
      return NextResponse.json(
        {
          error:
            "This candidate hasn't sat their interview yet, so there's nothing to retake — use Resend to send their link again.",
        },
        { status: 400 }
      );
    }
    const priorSession = await prisma.interviewSession.findUnique({
      where: { id: invite.sessionId },
      select: { status: true },
    });
    if (priorSession?.status !== "COMPLETED") {
      return NextResponse.json(
        {
          error:
            priorSession?.status === "IN_PROGRESS"
              ? "This candidate is still part-way through their interview — they can carry on with the link they already have."
              : "There's no completed interview here to retake.",
        },
        { status: 400 }
      );
    }

    // Same budget as creating an invite, because that is what this is.
    const retakeLimit = await checkRateLimit(`interview-invite-retake:${recruiterId}`, 20, 60 * 60 * 1000);
    if (!retakeLimit.allowed) {
      return NextResponse.json(
        { error: "You've granted a lot of retakes in the last hour — please slow down." },
        { status: 429 }
      );
    }

    const retakeCode = generateInviteCode();
    const retakeExpiresAt = inviteExpiryFromNow();
    const retakeSender = await resolveCompanySender(invite.recruiterId);
    const retakeCompany = brandedCompanyName(retakeSender, invite.companyName);

    let fresh;
    try {
      fresh = await prisma.interviewInvite.create({
        data: {
          token: generateInviteToken(),
          codeHash: hashInviteCode(retakeCode),
          // The ORIGINAL owner, not whoever clicked. A teammate granting a
          // retake must not quietly move the candidate into their own name —
          // the same rule the resend path follows for the reply-to address.
          recruiterId: invite.recruiterId,
          companyName: invite.companyName,
          candidateName: invite.candidateName,
          candidateEmail: invite.candidateEmail,
          candidatePhone: invite.candidatePhone,
          roleTitle: invite.roleTitle,
          jobDescription: invite.jobDescription,
          type: invite.type,
          experienceLevel: invite.experienceLevel,
          difficulty: invite.difficulty,
          targetQuestions: invite.targetQuestions,
          voice: invite.voice,
          // Carried over so an applicant-linked invite stays linked — losing
          // it would detach the retake from the application it belongs to and
          // break the assessment eligibility exemption that reads it.
          applicationId: invite.applicationId,
          expiresAt: retakeExpiresAt,
        },
      });
    } catch (err) {
      logError("api/recruiter/interview-invites retake create", err);
      return NextResponse.json(
        { error: "Couldn't set up the retake. Try again in a moment." },
        { status: 500 }
      );
    }

    const retakeUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz"}/interview/invite/${fresh.token}?c=${retakeCode}`;

    try {
      const emailed = await sendCompanyInterviewInviteEmail(
        invite.candidateEmail,
        invite.candidateName,
        retakeCompany,
        invite.roleTitle,
        retakeUrl,
        retakeCode,
        retakeExpiresAt.toLocaleString("en-GB", {
          day: "numeric",
          month: "long",
          hour: "2-digit",
          minute: "2-digit",
        }),
        { replyToEmail: retakeSender.replyTo }
      );
      if (!emailed.success) throw new Error("Email provider reported a failed send");
      await prisma.interviewInvite.update({
        where: { id: fresh.id },
        data: { emailSentAt: new Date() },
      });
    } catch (err) {
      logError("api/recruiter/interview-invites retake email", err);
      // The new invite row STAYS, unlike the resend path which rolls its
      // update back. There is nothing to roll back to here — the row is new,
      // and deleting it would throw away a live token the candidate may
      // already have been emailed by a partially-succeeded send. Resend
      // regenerates a code against it instead, which is the same recovery
      // the batch-create path offers for a failed send.
      const retakeActorName = await resolveActorName(recruiterId);
      await recordInviteEvent({
        inviteId: fresh.id,
        type: "INTERVIEW_RETAKE_GRANTED",
        actorType: "RECRUITER",
        actorId: recruiterId,
        actorName: retakeActorName,
        message: `Retake granted but the invitation email didn't send — ${invite.candidateName} has NOT been told. Use Resend on this row.`,
      });
      return NextResponse.json(
        {
          error:
            "The retake is set up but the email didn't send — open the new row and use Resend. The candidate hasn't been told yet.",
          inviteId: fresh.id,
        },
        { status: 502 }
      );
    }

    const retakeActor = await resolveActorName(recruiterId);
    // Both rows, deliberately — see the comment on the event type.
    await recordInviteEvent({
      inviteId: invite.id,
      type: "INTERVIEW_RETAKE_GRANTED",
      actorType: "RECRUITER",
      actorId: recruiterId,
      actorName: retakeActor,
      message: `Granted ${invite.candidateName} a retake. This report is from their first attempt and has been kept.`,
    });
    await recordInviteEvent({
      inviteId: fresh.id,
      type: "INTERVIEW_RETAKE_GRANTED",
      actorType: "RECRUITER",
      actorId: recruiterId,
      actorName: retakeActor,
      message: `Retake of an interview ${invite.candidateName} had already completed. The first attempt's report is kept on the earlier invite.`,
    });

    return NextResponse.json({ retake: true, inviteId: fresh.id });
  }

  if (action !== "resend") {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }

  // Checked against the SESSION, not the invite column. The invite's
  // COMPLETED flip can fail silently (see effectiveInviteStatus), and when it
  // did, this guard passed on a finished interview: the recruiter resent, the
  // candidate opened a brand-new email, and the link told them their
  // interview was already complete and under review. The resend was the only
  // step that did not know the interview had happened.
  if (invite.sessionId) {
    const session = await prisma.interviewSession.findUnique({
      where: { id: invite.sessionId },
      select: { status: true },
    });
    if (session?.status === "COMPLETED") {
      return NextResponse.json(
        {
          error:
            "This candidate has already completed their interview — resending would email them a link that tells them so. Open their report instead.",
        },
        { status: 400 }
      );
    }
  }
  if (invite.status === "COMPLETED") {
    return NextResponse.json({ error: "This candidate has already completed their interview." }, { status: 400 });
  }
  if (invite.status === "REVOKED") {
    return NextResponse.json({ error: "This invite was revoked — create a new one instead." }, { status: 400 });
  }

  const { allowed } = await checkRateLimit(`interview-invite-resend:${recruiterId}`, 20, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json({ error: "You've resent a lot of invites in the last hour — please slow down." }, { status: 429 });
  }

  // A resend issues a FRESH code and extends the expiry, rather than
  // re-sending the old one. The old code's plaintext doesn't exist anywhere
  // (only its hash is stored), so re-sending it is impossible by
  // construction — and rotating it is the better behaviour anyway: the
  // usual reason to resend is that the first email was lost, forwarded, or
  // sat unopened past the point where a leaked code should still work.
  // failedAttempts resets so a lock from code-guessing doesn't survive a
  // deliberate resend by the invite's owner.
  const code = generateInviteCode();
  const expiresAt = inviteExpiryFromNow();
  const previous = {
    codeHash: invite.codeHash,
    expiresAt: invite.expiresAt,
    failedAttempts: invite.failedAttempts,
    emailSentAt: invite.emailSentAt,
    reminderSentAt: invite.reminderSentAt,
  };

  await prisma.interviewInvite.update({
    where: { id },
    // reminderSentAt cleared on purpose: a resend issues a fresh 48-hour
    // window, and that new window deserves its own expiry nudge. This is a
    // new invitation, not a repeat of the old one.
    data: { codeHash: hashInviteCode(code), expiresAt, failedAttempts: 0, emailSentAt: new Date(), reminderSentAt: null },
  });

  const interviewUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz"}/interview/invite/${invite.token}?c=${code}`;

  // Company inbox, resolved from the invite's workspace owner — a resend by a
  // teammate must still route replies to the company, not that teammate.
  const resendSender = await resolveCompanySender(invite.recruiterId);

  try {
    const emailed = await sendCompanyInterviewInviteEmail(
      invite.candidateEmail,
      invite.candidateName,
      brandedCompanyName(resendSender, invite.companyName),
      invite.roleTitle,
      interviewUrl,
      code,
      expiresAt.toLocaleString("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }),
      { replyToEmail: resendSender.replyTo }
    );
    if (!emailed.success) throw new Error("Email provider reported a failed send");
  } catch (err) {
    logError("api/recruiter/interview-invites resend", err);
    try {
      await prisma.interviewInvite.update({ where: { id }, data: previous });
    } catch (rollbackErr) {
      logError("api/recruiter/interview-invites resend rollback", rollbackErr);
    }
    return NextResponse.json({ error: "Couldn't send that email — try again in a moment." }, { status: 502 });
  }

  const resendActor = await resolveActorName(recruiterId);
  await recordInviteEvent({
    inviteId: id,
    type: "INVITE_RESENT",
    actorType: "RECRUITER",
    actorId: recruiterId,
    actorName: resendActor,
    message: `${resendActor} resent the invite with a fresh code and a new 48-hour window`,
  });

  return NextResponse.json({ resent: true, expiresAt });
}
