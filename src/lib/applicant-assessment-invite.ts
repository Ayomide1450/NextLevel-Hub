import { prisma } from "@/lib/prisma";
import {
  generateInviteCode,
  hashInviteCode,
  inviteExpiryFromNow,
  generateInviteToken,
} from "@/lib/interview-invite";
import { getApplicantAccess, canManageApplicantsOf } from "@/lib/recruiter-applicant-access";
import { resolveVerifiedCompany } from "@/lib/recruiter-team";

// Bridges an on-platform applicant into the invite-keyed assessment surface.
//
// The gap this closes: a recruiter posts a job, applicants arrive as
// Application rows, the recruiter advances one to the Assessment stage — and
// nothing could happen, because issueAssessmentFromTemplate takes an
// `inviteId` and CandidateAssessment is keyed on InterviewInvite. Only
// off-platform candidates (who are created invite-first) and public-link
// self-registrants (for whom the register route already manufactures an
// invite) could be assessed. An applicant's only route was for the recruiter
// to re-type them by hand as an off-platform candidate, which duplicated the
// same person in the pipeline and split their history across two rows.
//
// The fix follows the public-link precedent rather than widening the data
// model: give the applicant an invite too. That keeps team visibility, the
// event trail, dedup, and the reminder sweeps working untouched, because all
// of them already filter through InterviewInvite.
//
// What this invite is NOT: an invitation to an AI interview. No email is sent
// from here, no code is given to the candidate, and nothing links to
// /interview/invite/<token>. It exists so the assessment has an owner. The
// codeHash and token are still populated with real random values rather than
// placeholders — they are NOT NULL columns, and a predictable value in a
// column whose whole purpose is to authenticate a candidate is a liability
// even when nothing currently reads it.

/** Starts at ASSESSMENT, not INTERVIEW: this candidate reached us by applying, not by being invited to interview. */
const SHIM_STAGE = "ASSESSMENT";

/**
 * Brings a soft-deleted shim invite back, because the recruiter just asked
 * to assess this applicant.
 *
 * This lookup deliberately does NOT use LIVE_INVITE_SCOPE the way every other
 * acting query now does, and the reason is the unique index. `(recruiterId,
 * applicationId)` is occupied by the deleted row, so filtering it out would
 * find nothing, then fail to create, then re-read nothing — a permanent
 * "that applicant could not be found" for anyone whose interview was ever
 * deleted.
 *
 * Reusing it silently is no better: the applicants page only renders
 * assessments whose invite is live, so the assessment would be created,
 * emailed, and then be invisible — and the card would still offer to send
 * one, making a fresh invisible assessment on every click.
 *
 * So: revive it. The recruiter's explicit "send this person an assessment"
 * is a clear statement that this candidate is back in play, which is exactly
 * what restoring the row expresses. A purge leaves status REVOKED, which
 * would otherwise keep the revived invite switched off.
 */
async function reviveIfDeleted(invite: {
  id: string;
  deletedAt: Date | null;
  status: string;
}): Promise<string> {
  if (!invite.deletedAt) return invite.id;
  await prisma.interviewInvite.update({
    where: { id: invite.id },
    data: {
      deletedAt: null,
      deletedBy: null,
      ...(invite.status === "REVOKED" ? { status: "PENDING" } : {}),
    },
  });
  return invite.id;
}

export type ApplicantInviteResult =
  | { ok: true; inviteId: string; created: boolean }
  | { ok: false; reason: "NOT_FOUND" | "FORBIDDEN" };

/**
 * Returns the InterviewInvite that represents `applicationId` for this
 * recruiter, creating it if this is the first time the applicant is being
 * assessed.
 *
 * Idempotent: the `(recruiterId, applicationId)` unique index is the real
 * guard, so two concurrent sends cannot produce two invites for one person.
 * The pre-read is the fast path, and the create is wrapped to fall back to a
 * re-read if it loses that race.
 *
 * The pre-read looks across the whole WORKSPACE, not just this caller. The
 * unique index is `(recruiterId, applicationId)`, so a colleague assessing an
 * applicant their teammate had already assessed would otherwise mint a second
 * shim invite for the same person — satisfying the index while producing the
 * exact duplicate this module was written to prevent. First to assess owns
 * the invite; everyone else in the workspace reuses it, which is also what
 * keeps the candidate's event trail on one row.
 */
export async function ensureInviteForApplication(
  applicationId: string,
  recruiterId: string
): Promise<ApplicantInviteResult> {
  const access = await getApplicantAccess(recruiterId);

  const existing = await prisma.interviewInvite.findFirst({
    where: { applicationId, recruiterId: { in: access.manageableRecruiterIds } },
    select: { id: true, deletedAt: true, status: true },
  });
  if (existing) return { ok: true, inviteId: await reviveIfDeleted(existing), created: false };

  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      id: true,
      user: { select: { name: true, email: true } },
      opportunity: {
        select: { id: true, title: true, organization: true, description: true, submittedBy: true },
      },
    },
  });
  if (!application) return { ok: false, reason: "NOT_FOUND" };

  // Ownership checked against the POSTING, matching every other applicant
  // route. A recruiter must not be able to mint an invite — and with it an
  // assessment and an email to a stranger — against somebody else's
  // applicants.
  if (!canManageApplicantsOf(application.opportunity.submittedBy, access)) {
    return { ok: false, reason: "FORBIDDEN" };
  }
  if (!application.user.email) return { ok: false, reason: "NOT_FOUND" };

  // The company this candidate will see on every email from here on, and the
  // one bug that made this a function call rather than a column read.
  //
  // This used to be `application.opportunity.organization` — free text from
  // the posting, which nobody verified. A recruiter holding a posting for one
  // organisation therefore emailed candidates branded as that organisation,
  // from our sending domain, with that name in the From header. It was
  // reported as "another company sent the interview", and it is an
  // impersonation vector in the general case.
  //
  // The verified company is the only name we can stand behind. The posting's
  // organisation is kept as the fallback and nothing more: these routes are
  // already verified-gated, so NOT_VERIFIED here means something upstream
  // changed, and a candidate seeing the posting's own name is a better
  // failure than one seeing "A hiring company".
  const company = await resolveVerifiedCompany(recruiterId);
  const companyName = company.ok ? company.companyName : application.opportunity.organization;

  try {
    const created = await prisma.interviewInvite.create({
      data: {
        token: generateInviteToken(),
        codeHash: hashInviteCode(generateInviteCode()),
        recruiterId,
        applicationId,
        opportunityId: application.opportunity.id,
        companyName,
        candidateName: application.user.name ?? application.user.email,
        candidateEmail: application.user.email,
        roleTitle: application.opportunity.title.slice(0, 200),
        jobDescription: application.opportunity.description ?? "",
        stage: SHIM_STAGE,
        stageUpdatedAt: new Date(),
        stageUpdatedBy: recruiterId,
        // Expiry is required by the schema. It governs the interview link,
        // which is never sent for a shim invite — the assessment carries its
        // own deadline (dueAt) and its own clock. Set to the standard window
        // rather than something far future so a shim invite can never be
        // mistaken for a live interview invitation.
        expiresAt: inviteExpiryFromNow(),
        // Deliberately NOT set: emailSentAt. Nothing was emailed from here,
        // and a timestamp would make the invite list claim otherwise.
      },
      select: { id: true },
    });
    return { ok: true, inviteId: created.id, created: true };
  } catch {
    // Lost the unique-index race with a concurrent send — re-read rather
    // than fail, since the other writer produced exactly what we wanted.
    const raced = await prisma.interviewInvite.findFirst({
      where: { applicationId, recruiterId },
      select: { id: true, deletedAt: true, status: true },
    });
    if (raced) return { ok: true, inviteId: await reviveIfDeleted(raced), created: false };
    return { ok: false, reason: "NOT_FOUND" };
  }
}
