import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/error-log";
import { generateInviteToken } from "@/lib/interview-invite";
import { getTeamContext } from "@/lib/recruiter-team";
import { createInterviewRoom } from "@/lib/daily";
import { meetingProviderLabel } from "@/lib/meeting-link";
import {
  allSlotsLapsed,
  isSlotBookable,
  joinWindowFor,
  validateSlots,
  type SlotRefusal,
  type ValidatedSlot,
} from "@/lib/final-interview-slots";

/**
 * The human interview round, where the CANDIDATE picks the time.
 *
 * Before this, a company-referred candidate could be moved to the
 * FINAL_INTERVIEW stage and that was the whole feature: a stage label and an
 * email saying somebody would be in touch. Arranging the call then happened
 * off-platform, which for the one group this product is actually built for —
 * candidates with no account, sourced off LinkedIn — meant falling back to
 * exactly the email ping-pong the AI interview exists to remove.
 *
 * ## The link we email is NOT a video URL
 *
 * This is the load-bearing decision in the whole feature, and it is forced by
 * Daily's free plan: it caps **simultaneously non-expired rooms at 5**, and
 * rooms expire six hours after their slot (see src/lib/daily.ts). A week of
 * booked interviews is therefore a week of live rooms, and the sixth booking
 * would get `null` back from room creation. The applicant flow gets away with
 * creating a room up front because it schedules one at a time; a week of
 * slots does not.
 *
 * So the candidate is emailed a stable page URL carrying this row's token,
 * and the Daily room is created **lazily, on first join**, then cached on
 * `roomUrl`. Three things fall out of that, all of them improvements:
 *
 *   1. At most one live room per interview actually happening now, so the cap
 *      is never approached.
 *   2. The emailed link cannot break. A raw Daily URL in an inbox is dead
 *      once the room expires or the time is changed; a page can always say
 *      what is true right now.
 *   3. PHONE and IN_PERSON formats use the identical flow with no video at
 *      all — the page just shows `locationNote` instead of a button.
 *
 * ## Or the company brings its own link
 *
 * `meetingUrl` (Google Meet, Zoom, Teams) takes precedence over the built-in
 * room in `resolveJoinUrl`, which costs nothing and removes the room cap
 * entirely. The emailed page link is what makes that possible with one link
 * and no OAuth: the recruiter pastes a reusable room URL once, before knowing
 * which time will be picked, and the page hands it over once a time exists.
 *
 * And then it hands it over PROPERLY — in the confirmation email, in the
 * calendar entry, and on the page from the moment of booking, with no join
 * window. Everything the window was protecting is a property of the room we
 * host (it has to be created, and nobody admits people to it); none of it is
 * true of a meeting link the company already owns and would have emailed out
 * itself. See `src/lib/meeting-link.ts`.
 *
 * ## Booking is a conditional write
 *
 * Two candidates can legitimately be offered overlapping slots, so booking
 * claims a slot with `updateMany ... where status: "OPEN"` and checks the
 * count. A blind update would silently double-book instead of telling the
 * second candidate to choose again — the same pattern `startAttempt` and the
 * close-out sweeps use, for the same reason.
 */

/** Interview formats. Plain strings, matching the column. */
export const FINAL_INTERVIEW_FORMATS = ["VIDEO", "PHONE", "IN_PERSON"] as const;
export type FinalInterviewFormat = (typeof FINAL_INTERVIEW_FORMATS)[number];

export function isFinalInterviewFormat(value: unknown): value is FinalInterviewFormat {
  return typeof value === "string" && (FINAL_INTERVIEW_FORMATS as readonly string[]).includes(value);
}

export type CreateFinalInterviewArgs = {
  inviteId: string;
  slots: Array<{ startsAt: Date }>;
  durationMins: number;
  format: FinalInterviewFormat;
  interviewerName?: string | null;
  interviewerEmail?: string | null;
  locationNote?: string | null;
  notes?: string | null;
  /**
   * A company-supplied Meet/Zoom/Teams link, already validated by
   * `validateMeetingUrl` at the route. Null means use the built-in room.
   */
  meetingUrl?: string | null;
};

export type CreateFinalInterviewResult =
  | { ok: true; id: string; token: string; slots: ValidatedSlot[] }
  | { ok: false; reason: SlotRefusal | "ALREADY_PENDING" };

/**
 * Offers a set of times to one candidate.
 *
 * Refuses when an un-booked offer is already outstanding. Two live offers for
 * one candidate means two sets of times, one email contradicting the other,
 * and a candidate who books the slot from the older message — so a recruiter
 * who wants to change the times cancels the first offer rather than stacking
 * a second on top of it.
 */
export async function createFinalInterview(
  args: CreateFinalInterviewArgs,
  now: Date = new Date()
): Promise<CreateFinalInterviewResult> {
  const validation = validateSlots(args.slots, args.durationMins, now);
  if (!validation.ok) return { ok: false, reason: validation.reason };

  const outstanding = await prisma.finalInterview.findFirst({
    where: { inviteId: args.inviteId, status: { in: ["AWAITING_CANDIDATE", "SCHEDULED"] } },
    select: { id: true },
  });
  if (outstanding) return { ok: false, reason: "ALREADY_PENDING" };

  const token = generateInviteToken();

  const created = await prisma.finalInterview.create({
    data: {
      inviteId: args.inviteId,
      token,
      durationMins: args.durationMins,
      format: args.format,
      interviewerName: args.interviewerName ?? null,
      interviewerEmail: args.interviewerEmail ?? null,
      locationNote: args.locationNote ?? null,
      notes: args.notes ?? null,
      // Only meaningful for a video call. Stored null otherwise rather than
      // kept "in case the format changes", because a phone interview carrying
      // a stale video link is how a candidate ends up in an empty room.
      meetingUrl: args.format === "VIDEO" ? (args.meetingUrl ?? null) : null,
      status: "AWAITING_CANDIDATE",
      invitedAt: now,
      slots: {
        create: validation.slots.map((slot) => ({
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          status: "OPEN",
        })),
      },
    },
    select: { id: true, token: true },
  });

  return { ok: true, id: created.id, token: created.token, slots: validation.slots };
}

export type CandidateFinalInterviewView = {
  id: string;
  companyName: string;
  roleTitle: string;
  candidateName: string;
  format: string;
  durationMins: number;
  interviewerName: string | null;
  locationNote: string | null;
  notes: string | null;
  status: string;
  scheduledAt: Date | null;
  /** Offered times. Past ones are included but not bookable — see below. */
  slots: Array<{ id: string; startsAt: Date; endsAt: Date; bookable: boolean; booked: boolean }>;
  /** Every offered time passed with nothing booked. */
  lapsed: boolean;
  /** Only meaningful once SCHEDULED. */
  join: { open: boolean; tooEarly: boolean; tooLate: boolean; opensAt: Date; closesAt: Date } | null;
  /**
   * The company's own meeting link, present from the moment the candidate
   * books — so they can put it in their calendar, open it from their phone's
   * meeting app, or copy it if a button misbehaves on a locked-down laptop.
   *
   * Not window-scoped. It is a link the company owns, admits people to, and
   * would have emailed out itself; withholding it until ten minutes before
   * protects nothing and strands anyone whose Join click fails. Null for the
   * built-in room, whose URL is still handed out only by `resolveJoinUrl`,
   * because reading it there is what CREATES it.
   */
  joinUrl: string | null;
  /**
   * "Google Meet", "Zoom", … when the company brought its own link, null when
   * the interview uses our embedded room.
   *
   * Sent regardless of the join window, unlike `joinUrl`, because it is a
   * label and not a credential — and the candidate needs it *before* the
   * window opens, which is when they are deciding whether they have to
   * install anything. A page that says "a video call in your browser" and
   * then hands over a Teams link has misled them at the only moment they
   * could have done something about it.
   */
  meetingProvider: string | null;
};

/**
 * What the candidate's page renders, from the token in their email.
 *
 * Never returns the built-in room URL — that is handed out only by
 * `resolveJoinUrl`, partly because reading it there is what creates it.
 * Putting it in this payload would make the page source a permanent join link
 * for anyone the email was forwarded to, which is the thing the window exists
 * to bound.
 *
 * A company-supplied link (`joinUrl`) IS returned, but only while the window
 * is open, which keeps that same bound — see the field's comment for why the
 * candidate needs to be able to read it rather than only click it.
 */
export async function loadFinalInterviewForCandidate(
  token: string,
  now: Date = new Date()
): Promise<CandidateFinalInterviewView | null> {
  const row = await prisma.finalInterview.findUnique({
    where: { token },
    include: {
      slots: { orderBy: { startsAt: "asc" } },
      invite: {
        select: { candidateName: true, companyName: true, roleTitle: true, deletedAt: true },
      },
    },
  });

  if (!row || row.invite.deletedAt) return null;
  // One response for unknown, cancelled and deleted alike — the same rule the
  // assessment and interview surfaces follow, so an unauthenticated caller
  // cannot learn which tokens exist.
  if (row.status === "CANCELLED") return null;

  const join =
    row.status === "SCHEDULED" && row.scheduledAt
      ? joinWindowFor(row.scheduledAt, row.durationMins, now)
      : null;
  const external = row.format === "VIDEO" && Boolean(row.meetingUrl);
  // As soon as they have booked, not only inside the join window. See the
  // branch in resolveJoinUrl: the window was protecting a room we host, and
  // a company's own meeting link is something they would email out anyway.
  const externalLinkNow = external && row.status === "SCHEDULED";

  return {
    id: row.id,
    companyName: row.invite.companyName,
    roleTitle: row.invite.roleTitle,
    candidateName: row.invite.candidateName,
    format: row.format,
    durationMins: row.durationMins,
    interviewerName: row.interviewerName,
    locationNote: row.locationNote,
    notes: row.notes,
    status: row.status,
    scheduledAt: row.scheduledAt,
    slots: row.slots.map((slot) => ({
      id: slot.id,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      bookable: isSlotBookable(slot, now),
      booked: slot.status === "BOOKED",
    })),
    lapsed: row.status === "AWAITING_CANDIDATE" && allSlotsLapsed(row.slots, now),
    join,
    joinUrl: externalLinkNow ? row.meetingUrl : null,
    meetingProvider: external && row.meetingUrl ? meetingProviderLabel(row.meetingUrl) : null,
  };
}

export type BookSlotResult =
  | { ok: true; scheduledAt: Date; interviewId: string }
  | {
      ok: false;
      reason: "NOT_FOUND" | "ALREADY_BOOKED" | "SLOT_TAKEN" | "SLOT_PASSED" | "LAPSED" | "CLASHES";
    };

/** Longest interview we allow, so the overlap window below stays bounded. */
const MAX_DURATION_MS = 240 * 60 * 1000;

/**
 * Is this time already taken by a DIFFERENT candidate of the same company?
 *
 * This check exists because the per-slot conditional write does NOT prevent
 * it, which was a real hole in the first version of this feature. Slots hang
 * off one `FinalInterview`, i.e. off one candidate — so candidate A's "Friday
 * 7pm" and candidate B's "Friday 7pm" are two separate `InterviewSlot` rows,
 * and claiming one says nothing about the other. A recruiter offering the same
 * nine evening times to a shortlist of seven would have had two people
 * confirmed into the same slot, both told they were booked, and the
 * interviewer double-booked with no warning anywhere.
 *
 * Checked across the whole workspace rather than per recruiter: a company's
 * hiring team shares the people doing the interviewing, so a clash with a
 * colleague's candidate is still a clash.
 *
 * Overlap is computed in JS over a bounded window rather than in SQL, because
 * the end of an interview is `scheduledAt + durationMins` and Prisma cannot
 * express that in a `where`. The window is the widest interview we allow, so
 * it stays a small read.
 */
async function clashesWithAnotherCandidate(
  finalInterviewId: string,
  recruiterIds: string[],
  startsAt: Date,
  durationMins: number
): Promise<boolean> {
  const myStart = startsAt.getTime();
  const myEnd = myStart + durationMins * 60 * 1000;

  const nearby = await prisma.finalInterview.findMany({
    where: {
      id: { not: finalInterviewId },
      status: "SCHEDULED",
      invite: { recruiterId: { in: recruiterIds }, deletedAt: null },
      scheduledAt: {
        gte: new Date(myStart - MAX_DURATION_MS),
        lte: new Date(myEnd + MAX_DURATION_MS),
      },
    },
    select: { scheduledAt: true, durationMins: true },
  });

  return nearby.some((other) => {
    if (!other.scheduledAt) return false;
    const otherStart = other.scheduledAt.getTime();
    const otherEnd = otherStart + other.durationMins * 60 * 1000;
    // Half-open intervals, so back-to-back interviews do NOT count as a
    // clash: 18:00–19:00 followed by 19:00–20:00 is a normal schedule.
    return otherStart < myEnd && otherEnd > myStart;
  });
}

/**
 * The candidate picks one time.
 *
 * `candidateTimeZone` is recorded as the browser reported it, so the company
 * can render the appointment as the candidate understood it rather than as
 * the server did. A bare local time in an email is how this feature gets
 * somebody to miss their interview.
 */
export async function bookSlot(
  token: string,
  slotId: string,
  candidateTimeZone: string | null,
  now: Date = new Date()
): Promise<BookSlotResult> {
  const row = await prisma.finalInterview.findUnique({
    where: { token },
    include: { slots: true, invite: { select: { deletedAt: true, recruiterId: true } } },
  });

  if (!row || row.invite.deletedAt || row.status === "CANCELLED") {
    return { ok: false, reason: "NOT_FOUND" };
  }
  // Re-booking is refused rather than allowed to overwrite: the interviewer
  // has the first time in their calendar, and silently moving it would have
  // two people turn up at different hours.
  if (row.status !== "AWAITING_CANDIDATE") return { ok: false, reason: "ALREADY_BOOKED" };

  const slot = row.slots.find((s) => s.id === slotId);
  if (!slot) return { ok: false, reason: "NOT_FOUND" };
  if (slot.status === "BOOKED") return { ok: false, reason: "SLOT_TAKEN" };
  if (slot.status === "WITHDRAWN") return { ok: false, reason: "SLOT_TAKEN" };
  if (!isSlotBookable(slot, now)) {
    return { ok: false, reason: allSlotsLapsed(row.slots, now) ? "LAPSED" : "SLOT_PASSED" };
  }

  // Checked BEFORE the claim, so a clash leaves the slot open for whoever
  // actually gets it rather than burning it.
  //
  // This is the cross-candidate half of the problem; the conditional write
  // below is only the within-candidate half. See
  // clashesWithAnotherCandidate for why both are needed.
  const team = await getTeamContext(row.invite.recruiterId).catch(() => null);
  const recruiterIds = team?.visibleRecruiterIds ?? [row.invite.recruiterId];
  if (await clashesWithAnotherCandidate(row.id, recruiterIds, slot.startsAt, row.durationMins)) {
    return { ok: false, reason: "CLASHES" };
  }

  // The claim. Two clicks on the same slot by the same candidate both pass
  // the read above and only one can match here — which is the entire reason
  // this is an updateMany with a status guard rather than an update.
  const claimed = await prisma.interviewSlot.updateMany({
    where: { id: slot.id, status: "OPEN" },
    data: { status: "BOOKED" },
  });
  if (claimed.count === 0) return { ok: false, reason: "SLOT_TAKEN" };

  await prisma.$transaction([
    prisma.finalInterview.update({
      where: { id: row.id },
      data: {
        status: "SCHEDULED",
        scheduledAt: slot.startsAt,
        candidateTimeZone: candidateTimeZone?.slice(0, 64) ?? null,
      },
    }),
    // The unchosen times are withdrawn, not left open: they are no longer on
    // offer to this candidate, and leaving them OPEN would let a second click
    // from a stale tab book a second slot for the same person.
    prisma.interviewSlot.updateMany({
      where: { finalInterviewId: row.id, status: "OPEN" },
      data: { status: "WITHDRAWN" },
    }),
  ]);

  return { ok: true, scheduledAt: slot.startsAt, interviewId: row.id };
}

export type JoinUrlResult =
  | {
      ok: true;
      url: string;
      /**
       * True when the URL is the company's own Meet/Zoom/Teams link rather
       * than our embedded room. The caller needs this because the two behave
       * differently for the person clicking: an external link leaves the site,
       * may put them in a waiting room, and should be shown as a plain
       * copyable address as well as a button.
       */
      external: boolean;
    }
  | { ok: false; reason: "NOT_FOUND" | "NOT_SCHEDULED" | "TOO_EARLY" | "TOO_LATE" | "NOT_VIDEO" | "ROOM_FAILED" };

/**
 * Hands out the video room, creating it on first use.
 *
 * A company-supplied link is returned immediately, with no window — see the
 * comment at the branch for why the window never applied to it.
 *
 * The BUILT-IN room is lazy by necessity (the 5-room cap — see the module
 * header) and gated on the join window by design: that URL is an
 * unauthenticated join link to a room we host and nobody admits people to,
 * so it should exist for the hour around the interview rather than from the
 * moment a time is picked.
 *
 * The created URL is cached on the row, so a refresh, a dropped connection,
 * or the interviewer and the candidate arriving separately all land in the
 * SAME room. Creating one per call would put the two of them in different
 * rooms, each waiting for the other.
 */
export async function resolveJoinUrl(
  token: string,
  now: Date = new Date()
): Promise<JoinUrlResult> {
  const row = await prisma.finalInterview.findUnique({
    where: { token },
    select: {
      id: true,
      status: true,
      format: true,
      scheduledAt: true,
      durationMins: true,
      meetingUrl: true,
      roomUrl: true,
      invite: { select: { deletedAt: true } },
    },
  });

  if (!row || row.invite.deletedAt || row.status === "CANCELLED") {
    return { ok: false, reason: "NOT_FOUND" };
  }
  if (row.status !== "SCHEDULED" || !row.scheduledAt) return { ok: false, reason: "NOT_SCHEDULED" };
  if (row.format !== "VIDEO") return { ok: false, reason: "NOT_VIDEO" };

  // The company's own link wins, and is checked BEFORE `roomUrl` so the two
  // can never both apply: whichever one the candidate got, the interviewer
  // resolves the same, since both sides come through here.
  //
  // NOT gated on the join window, unlike the built-in room below. The window
  // exists for two reasons that are both properties of OUR room and neither
  // of which applies here: the Daily room does not exist until someone asks
  // for it (so the window bounds when it gets created, against a 5-room cap),
  // and a room we host has no doorman. A Meet/Zoom/Teams link is an ordinary
  // meeting link the company already owns, admits people to by hand, and
  // would email out itself — so making a candidate wait for it, and routing
  // them through a page to get it, is ceremony that protects nothing. They
  // get it the moment they book, in the confirmation email and on the page,
  // which is how every other calendar invitation in the world works.
  if (row.meetingUrl) return { ok: true, url: row.meetingUrl, external: true };

  const window = joinWindowFor(row.scheduledAt, row.durationMins, now);
  if (window.tooEarly) return { ok: false, reason: "TOO_EARLY" };
  if (window.tooLate) return { ok: false, reason: "TOO_LATE" };

  if (row.roomUrl) return { ok: true, url: row.roomUrl, external: false };

  const url = await createInterviewRoom(row.scheduledAt);
  if (!url) {
    logError("final-interview-room", new Error(`Daily room creation failed for ${row.id}`));
    return { ok: false, reason: "ROOM_FAILED" };
  }

  // Conditional on roomUrl still being null, so two people joining within the
  // same second converge on one room rather than the later write winning and
  // splitting them.
  const claimed = await prisma.finalInterview.updateMany({
    where: { id: row.id, roomUrl: null },
    data: { roomUrl: url },
  });
  if (claimed.count === 0) {
    const fresh = await prisma.finalInterview.findUnique({
      where: { id: row.id },
      select: { roomUrl: true },
    });
    return fresh?.roomUrl
      ? { ok: true, url: fresh.roomUrl, external: false }
      : { ok: true, url, external: false };
  }

  return { ok: true, url, external: false };
}

/** Cancels an outstanding offer so a fresh set of times can be sent. */
export async function cancelFinalInterview(
  id: string,
  visibleRecruiterIds: string[]
): Promise<boolean> {
  const row = await prisma.finalInterview.findFirst({
    where: { id, invite: { recruiterId: { in: visibleRecruiterIds } } },
    select: { id: true, status: true },
  });
  if (!row || row.status === "COMPLETED") return false;

  await prisma.$transaction([
    prisma.finalInterview.update({ where: { id: row.id }, data: { status: "CANCELLED" } }),
    prisma.interviewSlot.updateMany({
      where: { finalInterviewId: row.id, status: { in: ["OPEN", "BOOKED"] } },
      data: { status: "WITHDRAWN" },
    }),
  ]);
  return true;
}
