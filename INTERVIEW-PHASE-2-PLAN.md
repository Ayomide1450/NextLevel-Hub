# AI Interview Phase 2 — Assessment, Reference check, Final interview, Offer

Status: **Assessment built (Round 53, on `dev`, not merged). The other three
are schema-only.** This document is the contract for the remaining work. Read
it before touching any of the four models.

## The constraint that shapes everything

A company-referred candidate **has no `User` row**. That is the entire premise
of `InterviewInvite` (the company sourced them on LinkedIn and wants only the
interview step), and it is what makes every page below harder than its
equivalent on the `Application` side:

- They never touch NextAuth. Every candidate-facing page authenticates through
  the opaque `nlh_candidate_sid` cookie and a `CandidateSession` row, exactly
  like `/interview/live/[id]`.
- Every candidate-facing page must live **outside** `/app/*`, `/recruiter/*`
  and `/admin/*`, because `src/proxy.ts` gates all three.
- `Notification` rows are unavailable to them (`Notification.userId` is a hard
  FK to `User`), so **email is the only channel**. Each stage below therefore
  needs its own company-branded letter via `wrapCompanyEmailTemplate`.
- `sendInterviewScheduledEmail` already exists but assumes a `User` — do not
  reuse it for these candidates without checking that.

Everything hangs off `InterviewInvite`, not `Application`. The existing
`Offer` model is `Application`-scoped and must not be repurposed: an
off-platform candidate has no application to attach it to.

## Stage → artifact map

`InterviewInvite.stage` already carries the pipeline position (see
`src/lib/interview-stage.ts`). Phase 2 gives three of those stages a real
artifact instead of just a label:

| Stage | Artifact | Candidate does |
|---|---|---|
| `ASSESSMENT` | `CandidateAssessment` | Opens a brief, uploads/pastes a submission |
| `FINAL_INTERVIEW` | `FinalInterview` + `InterviewSlot` | **Picks a slot** from the company's offered times |
| `REFERENCE_CHECK` | `ReferenceRequest` | Supplies referees; referees fill a form |
| `OFFER` | `CandidateOffer` | Reads the offer, accepts or declines |

Moving a candidate to one of these stages should *offer* to create the
artifact, not create it silently — a recruiter reorganising their board must
not accidentally email a stranger a take-home test.

## Scheduling (the hard one)

The user's requirement: **when a candidate is moved to final interview they
pick a time, within 1–2 weeks.**

Design:
1. Recruiter creates a `FinalInterview` and offers N concrete `InterviewSlot`
   rows (not a free-form availability calendar — concrete slots are far less
   work and strictly better UX for a candidate choosing once).
2. Candidate gets a company-branded letter with a link to
   `/interview/schedule/[token]`, listing the open slots.
3. Picking one sets `InterviewSlot.status = BOOKED`, stamps
   `FinalInterview.scheduledAt`, emails both sides, and writes an
   `InterviewInviteEvent` (`SCHEDULED`).
4. A slot taken by someone else must fail cleanly — two candidates can be
   offered overlapping slots, so the booking write needs to be conditional
   (`updateMany` with `status: "OPEN"` in the where, then check `count`),
   not a blind `update`.

**The venue is Zoom** (confirmed 30 Nov 2026). The company pastes its own Zoom
link; we do not integrate with Zoom's API, create meetings on their behalf, or
hold a Zoom credential. `FinalInterview.format = "VIDEO"` plus the existing
`locationNote` column already carry it — the link goes in `locationNote` and is
repeated in both the slot-offer email and the confirmation.

This is the same call CLAUDE.md records for admin team chat: realtime media is
a third-party embed, never in-house. The difference here is that a final
interview is a human-to-human call between the company and the candidate, so
there is nothing for this app to host at all — it only has to carry a URL and a
time. Validate the pasted link through `validate-external-url.ts` like every
other admin-supplied URL, and do NOT require a zoom.us host: a company that
runs the call on Teams or Meet instead should not be blocked by a field label.

**Timezone is the trap.** Store UTC only. Render in the candidate's detected
zone AND spell out the offset in the email (an email client won't run JS), e.g.
"Tue 9 Dec, 3:00 PM (WAT, UTC+1)". Never send a bare local time.

The 1–2 week bound is enforced at slot-creation time (`MAX_SLOT_HORIZON_DAYS`),
not at booking time — a candidate must never be shown a slot they can't take.

## Models (landed)

See `prisma/schema.prisma`. All five are keyed to `InterviewInvite` with
`onDelete: Cascade`, all carry `token` where the candidate needs a URL, and all
follow the existing conventions: plain-string status (the sets will grow),
denormalized actor names, soft delete where a record must survive.

## Remaining work, in dependency order

1. ~~**Assessment**~~ — **BUILT in Round 53** (commits `87f4846`, `c211e0a`, `f5d27a9` on `dev`; not
   merged at time of writing). It grew well beyond the bullet below, because the user asked for a
   **live, timed, role-specific test** rather than a take-home brief. What actually shipped:
   - `kind: "LIVE_TIMED"` alongside the original `TAKE_HOME` on `CandidateAssessment`. The take-home
     path described below still exists and is untouched — the file-upload half of it is the one piece
     of this bullet that was NOT built, because a structured timed test has no submission file.
   - Four new models: `AssessmentTemplate` (the reusable question set, copied per candidate),
     `AssessmentQuestion`, `AssessmentAnswer`, `AssessmentPublicLink`.
   - 16 role families × a fixed item mix of six item types (`src/lib/assessment-roles.ts`), AI
     generation constrained by that mix (`assessment-generate.ts`), a server-authoritative timer
     (`assessment-timer.ts`), three-layer scoring (`assessment-scoring.ts`), and an integrity module
     that is a deliberate sibling of `interview-integrity.ts` rather than a reuse of it
     (`assessment-integrity.ts` — a written test is paste-heavy, has a clock, and has correct answers,
     so three of its signals don't exist on the interview side).
   - Recruiter UI at `/recruiter/assessments`; candidate UI at `/assessment/[token]` and the public
     self-registration entry point `/assessment/apply/[token]`.
   - Three company-branded letters (invite, reminder, received) and a reminder sweep added to the
     EXISTING synthetic-checks tick as instructed — no second cron entry.
   - See `handoff.md` Round 53 for the dozen non-obvious decisions that are load-bearing.

   Original scope, kept for reference:
   - `POST/GET /api/recruiter/assessments` + `[id]` (create, list, score)
   - Candidate page `/assessment/[token]` — brief, text answer and/or file upload
   - Reuse `uploadTeamChatFile`'s private-bucket + signed-URL shape; do **not**
     put candidate submissions in a public bucket
   - Company-branded "you have an assessment" letter + a deadline reminder
     (extend `sendDueInviteReminders`, don't write a second sweep)
2. **Final interview + scheduling** (the flagship)
   - Recruiter slot composer (offer 3–6 slots inside the horizon)
   - `/interview/schedule/[token]` candidate picker
   - Conditional booking write; reschedule and cancel paths
   - `.ics` attachment on the confirmation to both sides
3. **Reference check**
   - Candidate supplies referees at `/references/[token]`
   - Referee form at `/reference/[token]` — **no login, single-use token**;
     treat the referee as a third party who never consented to an account
   - Rate-limit per token; a reference form is a phishing-shaped surface
4. **Offer**
   - Structured offer (amount/currency/period mirroring `Opportunity.salaryMin`)
   - `/offer/[token]` accept/decline, with the accept writing
     `stage = ACCEPTED` and firing the existing welcome letter
   - A revised offer is a **new row**, never an edit (same reasoning as `Offer`)

## Known gaps to fix alongside

- `interview-stage.ts` labels `ASSESSMENT` as "Sent a take-home or test",
  which will become a lie if the stage can be set without creating one. Make
  the label follow reality once the artifact exists.
- The recruiter list groups by `status` (interview progress). Once stages carry
  artifacts, the Completed section wants a second grouping **by stage**, or a
  board view — 15 candidates spread across six stages in one flat list is
  the thing this page will fail at next.
