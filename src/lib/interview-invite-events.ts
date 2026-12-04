import { prisma } from "@/lib/prisma";

export type InterviewInviteEventType =
  | "STAGE_CHANGED"
  | "CANDIDATE_EMAILED"
  | "DELETED"
  | "RESTORED"
  | "PURGED"
  | "INVITE_RESENT"
  | "INVITE_REVOKED"
  | "REMINDER_SENT"
  // A reminder we tried to send and could not. Recorded on the candidate's
  // timeline, not just in ErrorLog, because the recruiter is the one being
  // asked to chase the candidate by hand and ErrorLog is admin-only — a
  // "didn't send" with nothing behind it is unretraceable by the person it
  // was reported to.
  | "REMINDER_FAILED"
  // The candidate said something went wrong during their interview. The only
  // event type the candidate authors — see InterviewIssueReport.
  | "ISSUE_REPORTED"
  // Phase 2, ASSESSMENT stage. SENT/SCORED have a recruiter actor;
  // STARTED/SUBMITTED are authored by the candidate, and the distinction is
  // the same one CANDIDATE exists for below — "they never started it" and
  // "we never sent it" must not look alike in the trail.
  | "ASSESSMENT_SENT"
  | "ASSESSMENT_STARTED"
  | "ASSESSMENT_SUBMITTED"
  | "ASSESSMENT_SCORED"
  // A candidate who arrived through a shared public link rather than being
  // invited by name. Recorded because it is the one case where the
  // candidate's own identity is self-asserted rather than proven by an
  // emailed code, and whoever reads the report should see that stated.
  | "SELF_REGISTERED"
  // Phase 2, FINAL_INTERVIEW stage. Split the same way the ASSESSMENT_*
  // events are, and for the sharper version of the same reason: the whole
  // point of this stage is that the CANDIDATE chose the time, so a trail that
  // recorded the booking against the recruiter would misattribute the one
  // decision the feature exists to hand over. OFFERED has a recruiter actor,
  // BOOKED has a candidate one.
  | "FINAL_INTERVIEW_OFFERED"
  | "FINAL_INTERVIEW_BOOKED"
  | "FINAL_INTERVIEW_CANCELLED"
  // What the recruiter says actually happened. Recorded rather than inferred
  // from the clock, because "nobody turned up" and "nobody got round to
  // saying" are different facts and only a person can tell them apart.
  | "FINAL_INTERVIEW_COMPLETED"
  // The company asked a candidate to sit the interview AGAIN. Recorded on
  // BOTH rows — the finished one, which keeps its report, and the fresh one —
  // because otherwise a reader of either sees an inexplicable duplicate: two
  // interviews for one person and one role, with nothing saying the second
  // was granted on purpose or by whom. The report of a retaken interview is
  // also a thing a candidate might reasonably contest, so "who let them go
  // again, and when" has to survive.
  | "INTERVIEW_RETAKE_GRANTED";

// CANDIDATE is deliberately part of this union rather than being folded into
// SYSTEM: a trail that cannot distinguish "the platform did this" from "the
// person being interviewed said this" is useless for the one case that
// matters, which is a company reading a low score next to a report that the
// questions never played.
export type InterviewInviteActor = "RECRUITER" | "SYSTEM" | "CANDIDATE";

/**
 * Append-only accountability entry for one candidate's interview — see
 * InterviewInviteEvent in schema.prisma for why this exists (a shared
 * workspace had no way to answer "who rejected her?", because the invite row
 * only ever held the latest actor and each change overwrote the last).
 *
 * Fire-and-forget, same convention as recordApplicationEvent and
 * createNotification: a failed trail write must never block the action it
 * was recording. The alternative — a rejection that fails because logging it
 * failed — is worse than a gap in the log.
 */
export async function recordInviteEvent({
  inviteId,
  type,
  actorType,
  actorId,
  actorName,
  message,
}: {
  inviteId: string;
  type: InterviewInviteEventType;
  actorType: InterviewInviteActor;
  actorId?: string | null;
  actorName?: string | null;
  message: string;
}): Promise<void> {
  await prisma.interviewInviteEvent
    .create({
      data: {
        inviteId,
        type,
        actorType,
        actorId: actorId ?? null,
        actorName: actorName ?? null,
        message,
      },
    })
    .catch(() => {});
}

/**
 * Display name for whoever performed an action, resolved once at write time
 * so the trail keeps reading correctly after that account is gone. Falls back
 * to the email, then to a neutral label — never to a raw user id, which tells
 * a reader nothing.
 */
export async function resolveActorName(userId: string): Promise<string> {
  const user = await prisma.user
    .findUnique({ where: { id: userId }, select: { name: true, email: true } })
    .catch(() => null);
  return user?.name?.trim() || user?.email || "A teammate";
}
