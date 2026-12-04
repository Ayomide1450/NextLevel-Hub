import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";
import { getTeamContext, resolveVerifiedCompany } from "@/lib/recruiter-team";
import { LIVE_INVITE_SCOPE } from "@/lib/interview-invite-scope";
import { resolveCompanySender, brandedCompanyName } from "@/lib/company-sender";
import { recordInviteEvent, resolveActorName } from "@/lib/interview-invite-events";
import { sendFinalInterviewInviteEmail } from "@/lib/email";
import {
  createFinalInterview,
  cancelFinalInterview,
  isFinalInterviewFormat,
} from "@/lib/final-interview";
import { SLOT_REFUSAL_MESSAGES, isValidDuration } from "@/lib/final-interview-slots";
import {
  validateMeetingUrl,
  MEETING_LINK_REFUSALS,
  MAX_MEETING_URL_LENGTH,
} from "@/lib/meeting-link";
import { checkAssessmentEligibility } from "@/lib/assessment-eligibility";

export const maxDuration = 30;

function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz";
}

/**
 * POST /api/recruiter/interview-invites/[id]/final-interview
 * Body: { slots: string[] (ISO), durationMins, format, interviewerName?,
 *         interviewerEmail?, locationNote?, notes?, meetingUrl? }
 *
 * Offers a set of concrete times to one candidate and emails them a link to
 * pick from. Concrete slots rather than a free-form availability calendar:
 * far less to build, and strictly better for somebody who is choosing exactly
 * once.
 *
 * Verified-company gated like every other route that emails a stranger, and
 * eligibility-gated on the same rule as the assessment send — a candidate who
 * never completed their AI interview has not reached this stage, and one who
 * has already been rejected must never receive an interview invitation.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const company = await resolveVerifiedCompany(recruiterId);
  if (!company.ok) {
    return NextResponse.json(
      {
        error:
          company.reason === "NOT_RECRUITER"
            ? "Only recruiter accounts can arrange interviews."
            : "Your company needs to be verified before you can contact candidates.",
      },
      { status: 403 }
    );
  }

  const team = await getTeamContext(recruiterId);
  if (!team.canInviteCandidates) {
    return NextResponse.json(
      { error: "Your access level is read-only, so you cannot arrange interviews." },
      { status: 403 }
    );
  }

  const { allowed } = await checkRateLimit(`final-interview-offer:${recruiterId}`, 60, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json(
      { error: "You've arranged a lot of interviews in the last hour. Try again shortly." },
      { status: 429 }
    );
  }

  let body: {
    slots?: unknown;
    durationMins?: unknown;
    format?: unknown;
    interviewerName?: unknown;
    interviewerEmail?: unknown;
    locationNote?: unknown;
    notes?: unknown;
    meetingUrl?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const invite = await prisma.interviewInvite.findFirst({
    where: { id, recruiterId: { in: team.visibleRecruiterIds }, ...LIVE_INVITE_SCOPE },
    select: {
      id: true,
      candidateName: true,
      candidateEmail: true,
      companyName: true,
      roleTitle: true,
      status: true,
      stage: true,
      applicationId: true,
      recruiterId: true,
    },
  });
  if (!invite) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const eligibility = checkAssessmentEligibility(invite);
  if (!eligibility.eligible) {
    const message =
      eligibility.reason === "ALREADY_DECIDED"
        ? "You've already made a decision about this candidate, so an interview invitation shouldn't be sent to them now."
        : eligibility.reason === "INTERVIEW_REVOKED"
          ? "You revoked this candidate's interview invite, so they never completed it. Invite them again first."
          : "This candidate hasn't completed their AI interview yet, so they haven't reached the final-interview stage.";
    return NextResponse.json({ error: message }, { status: 409 });
  }

  const durationMins = typeof body.durationMins === "number" ? body.durationMins : 45;
  if (!isValidDuration(durationMins)) {
    return NextResponse.json({ error: SLOT_REFUSAL_MESSAGES.INVALID_DURATION }, { status: 400 });
  }

  const format = isFinalInterviewFormat(body.format) ? body.format : "VIDEO";

  const rawSlots = Array.isArray(body.slots) ? body.slots : [];
  const slots = rawSlots
    .filter((s): s is string => typeof s === "string")
    .map((s) => ({ startsAt: new Date(s) }));

  const text = (value: unknown, max: number): string | null =>
    typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

  // A company-supplied Meet/Zoom/Teams link, used instead of the built-in
  // room. Refused rather than silently dropped when it doesn't parse: a
  // recruiter who pasted a link and got a Daily room instead would only find
  // out from the candidate, after the interview.
  let meetingUrl: string | null = null;
  if (format === "VIDEO" && text(body.meetingUrl, MAX_MEETING_URL_LENGTH + 1)) {
    const link = validateMeetingUrl(body.meetingUrl);
    if (!link.ok) {
      return NextResponse.json({ error: MEETING_LINK_REFUSALS[link.reason] }, { status: 400 });
    }
    meetingUrl = link.url;
  }

  try {
    const created = await createFinalInterview({
      inviteId: invite.id,
      slots,
      durationMins,
      format,
      interviewerName: text(body.interviewerName, 120),
      interviewerEmail: text(body.interviewerEmail, 200),
      locationNote: text(body.locationNote, 500),
      notes: text(body.notes, 1000),
      meetingUrl,
    });

    if (!created.ok) {
      if (created.reason === "ALREADY_PENDING") {
        return NextResponse.json(
          {
            error:
              "This candidate already has an interview offer outstanding. Cancel that one first — two live offers means two sets of times, and they might book from the older email.",
          },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: SLOT_REFUSAL_MESSAGES[created.reason] }, { status: 400 });
    }

    const bookingUrl = `${appUrl()}/interview/final/${created.token}`;
    const sender = await resolveCompanySender(invite.recruiterId);
    const actorName = await resolveActorName(recruiterId);

    const email = await sendFinalInterviewInviteEmail(
      invite.candidateEmail,
      invite.candidateName,
      brandedCompanyName(sender, invite.companyName),
      invite.roleTitle,
      bookingUrl,
      {
        slots: created.slots,
        durationMins,
        format,
        interviewerName: text(body.interviewerName, 120),
        notes: text(body.notes, 1000),
        replyToEmail: sender.replyTo,
        companyLogoUrl: sender.logoUrl,
      }
    );

    // The stage IS this, so it moves with the offer rather than leaving the
    // recruiter to set it by hand and the candidate's record disagreeing with
    // the email they just received.
    await prisma.interviewInvite.update({
      where: { id: invite.id },
      data: { stage: "FINAL_INTERVIEW", stageUpdatedAt: new Date(), stageUpdatedBy: recruiterId },
    });

    await recordInviteEvent({
      inviteId: invite.id,
      type: "FINAL_INTERVIEW_OFFERED",
      actorType: "RECRUITER",
      actorId: recruiterId,
      message: `${actorName} offered ${created.slots.length} interview ${
        created.slots.length === 1 ? "time" : "times"
      } to ${invite.candidateName}`,
    });

    return NextResponse.json({
      id: created.id,
      token: created.token,
      bookingUrl,
      slots: created.slots,
      // DUPLICATE is not a failure — the provider already has this exact
      // letter for this offer, so the candidate has been told.
      emailed: email.success || email.outcome === "DUPLICATE",
    });
  } catch (err) {
    logError("final-interview-offer", err);
    return NextResponse.json(
      { error: "Could not arrange that interview. Please try again." },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/recruiter/interview-invites/[id]/final-interview?fid=<id>
 *
 * Cancels an outstanding offer so a fresh set of times can be sent. Does not
 * email the candidate: the recruiter is cancelling in order to re-offer, and
 * a "your interview is cancelled" message immediately followed by new times
 * is worse than the new times alone.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(recruiterId);
  if (!team.canInviteCandidates) {
    return NextResponse.json({ error: "Your access level is read-only." }, { status: 403 });
  }

  const finalInterviewId = new URL(request.url).searchParams.get("fid");
  if (!finalInterviewId) {
    return NextResponse.json({ error: "Which interview?" }, { status: 400 });
  }

  try {
    const cancelled = await cancelFinalInterview(finalInterviewId, team.visibleRecruiterIds);
    if (!cancelled) {
      return NextResponse.json(
        { error: "That interview could not be cancelled." },
        { status: 409 }
      );
    }

    const actorName = await resolveActorName(recruiterId);
    await recordInviteEvent({
      inviteId: id,
      type: "FINAL_INTERVIEW_CANCELLED",
      actorType: "RECRUITER",
      actorId: recruiterId,
      message: `${actorName} cancelled the outstanding interview offer`,
    });

    return NextResponse.json({ cancelled: true });
  } catch (err) {
    logError("final-interview-cancel", err);
    return NextResponse.json({ error: "Could not cancel that interview." }, { status: 500 });
  }
}
