import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";
import { bookSlot, loadFinalInterviewForCandidate } from "@/lib/final-interview";
import { resolveCompanySender, brandedCompanyName } from "@/lib/company-sender";
import { recordInviteEvent } from "@/lib/interview-invite-events";
import { sendFinalInterviewBookedEmail, sendInterviewerBookedEmail } from "@/lib/email";
import { meetingProviderLabel } from "@/lib/meeting-link";

export const maxDuration = 30;

function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz";
}

const REFUSALS: Record<string, string> = {
  NOT_FOUND: "This interview link isn't valid any more.",
  ALREADY_BOOKED:
    "You've already booked a time for this interview. Check your email for the confirmation, or reply to it if you need to rearrange.",
  SLOT_TAKEN: "Somebody just took that time. Please choose another one.",
  SLOT_PASSED: "That time has passed. Please choose another one.",
  // Worded as the company being busy rather than as the candidate doing
  // something wrong — they picked a time they were offered, and the clash is
  // ours. Deliberately does not reveal that another candidate exists.
  CLASHES:
    "The team is no longer free at that time. Please choose another one — the remaining times are up to date.",
  LAPSED:
    "All of the times offered have now passed. Reply to the email you received and the hiring team will send fresh ones.",
};

/**
 * POST /api/final-interview/[token]/book
 * Body: { slotId, timeZone? }
 *
 * The candidate picks their time. `bookSlot` claims the slot with a
 * conditional write, so two candidates offered the same time cannot both get
 * it — the second is told to choose again rather than being silently
 * double-booked.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!token || token.length < 32) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const limit = await checkRateLimit(`final-interview-book:${token}`, 20, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many attempts. Wait a moment." }, { status: 429 });
  }

  let body: { slotId?: unknown; timeZone?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const slotId = typeof body.slotId === "string" ? body.slotId : "";
  if (!slotId) return NextResponse.json({ error: "Pick a time." }, { status: 400 });

  const timeZone = typeof body.timeZone === "string" ? body.timeZone : null;

  try {
    const result = await bookSlot(token, slotId, timeZone);
    if (!result.ok) {
      return NextResponse.json(
        { error: REFUSALS[result.reason] ?? "That time couldn't be booked.", reason: result.reason },
        { status: result.reason === "NOT_FOUND" ? 404 : 409 }
      );
    }

    // Confirmation, and the record on the recruiter's side. Both are
    // fire-and-forget relative to the booking itself: the slot is already
    // claimed, and failing the request now would invite the candidate to book
    // again — which they cannot, since re-booking is refused.
    const row = await prisma.finalInterview.findUnique({
      where: { id: result.interviewId },
      select: {
        id: true,
        durationMins: true,
        format: true,
        interviewerName: true,
        interviewerEmail: true,
        candidateTimeZone: true,
        locationNote: true,
        meetingUrl: true,
        inviteId: true,
        invite: {
          select: {
            candidateName: true,
            candidateEmail: true,
            companyName: true,
            roleTitle: true,
            recruiterId: true,
          },
        },
      },
    });

    if (row) {
      const sender = await resolveCompanySender(row.invite.recruiterId).catch(() => ({
        replyTo: null,
        logoUrl: null,
        companyName: null,
      }));

      await sendFinalInterviewBookedEmail(
        row.invite.candidateEmail,
        row.invite.candidateName,
        brandedCompanyName(sender, row.invite.companyName),
        row.invite.roleTitle,
        `${appUrl()}/interview/final/${token}`,
        {
          scheduledAt: result.scheduledAt,
          durationMins: row.durationMins,
          format: row.format,
          interviewerName: row.interviewerName,
          locationNote: row.locationNote,
          replyToEmail: sender.replyTo,
          companyLogoUrl: sender.logoUrl,
          meetingProvider: row.meetingUrl ? meetingProviderLabel(row.meetingUrl) : null,
          // The link itself, when the company brought one. It is theirs, they
          // admit people to it, and they would have emailed it out anyway —
          // so it belongs in the confirmation and in the calendar entry. The
          // built-in room's URL still never goes in an inbox: it does not
          // exist until someone asks for it, and it expires.
          meetingUrl: row.meetingUrl,
        }
      ).catch((err) => logError("final-interview-booked-email", err));

      // The interviewer is told too, when there is one to tell. Without this
      // the hiring manager doing the interview never learns it exists and the
      // recruiter forwards it by hand — the ping-pong this feature removes.
      if (row.interviewerEmail) {
        await sendInterviewerBookedEmail(row.interviewerEmail, {
          interviewerName: row.interviewerName,
          candidateName: row.invite.candidateName,
          roleTitle: row.invite.roleTitle,
          scheduledAt: result.scheduledAt,
          durationMins: row.durationMins,
          format: row.format,
          candidateTimeZone: row.candidateTimeZone,
          reportUrl: `${appUrl()}/recruiter/interview-invites/${row.inviteId}`,
        }).catch((err) => logError("final-interview-interviewer-email", err));
      }

      // actorType CANDIDATE: the whole point of this feature is that the
      // candidate chose, and a trail saying the recruiter set the time would
      // misrepresent who did what.
      await recordInviteEvent({
        inviteId: row.inviteId,
        type: "FINAL_INTERVIEW_BOOKED",
        actorType: "CANDIDATE",
        message: `${row.invite.candidateName} booked their final interview for ${result.scheduledAt.toUTCString()}`,
      }).catch((err) => logError("final-interview-booked-event", err));
    }

    const view = await loadFinalInterviewForCandidate(token);
    return NextResponse.json({ booked: true, scheduledAt: result.scheduledAt, interview: view });
  } catch (err) {
    logError("final-interview-book", err);
    return NextResponse.json({ error: "Could not book that time. Please try again." }, { status: 500 });
  }
}
