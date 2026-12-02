import { getTeamContext } from "@/lib/recruiter-team";

// Who may manage the applicants to a posting.
//
// The whole interview/assessment surface resolves visibility through
// getTeamContext() and filters on `recruiterId: { in: visibleRecruiterIds }`.
// The applicant surface did not: every route under api/recruiter/applications
// and api/recruiter/applicants checked `opportunity.submittedBy === userId`
// directly. So the post-job pipeline was single-user — a colleague invited
// into a workspace could read a candidate's interview report but could not
// see, let alone move, the application that interview was requested from.
// Half a hiring pipeline is arguably worse than none: the report says
// "strong hire" and the only person who can act on it is the account owner.
//
// This module is the single place that answers the question, for the same
// reason getTeamContext returns ids rather than a boolean per check — an
// `isTeammate()` bolted onto each of the ten-odd routes is how one of them
// ends up forgotten and leaks another company's applicants.
//
// A VIEWER gets no team-wide access here, only their own postings. That is
// deliberate and is the one place this module's rule differs from the
// interview surface's. VIEWER exists to let a colleague READ candidate
// reports; the applicant card is almost entirely writes — status moves,
// screening requests, interview scheduling, document requests, every one of
// which emails or notifies the candidate. Rather than ship a card with most
// of its controls disabled, a viewer keeps the reports surface they were
// invited for and the pipeline stays with the people who run it.

export type ApplicantAccess = {
  /**
   * Every recruiter id whose postings' applicants this user may manage.
   * Always contains the caller's own id, so a recruiter with no team behaves
   * exactly as it did before this existed.
   */
  manageableRecruiterIds: string[];
  /** True when the caller is acting with team-wide reach rather than alone. */
  isTeamWide: boolean;
};

export async function getApplicantAccess(userId: string): Promise<ApplicantAccess> {
  const team = await getTeamContext(userId);

  // canInviteCandidates is TeamContext's "full access, not a viewer" flag
  // (true for an owner, and for a member at TEAM_ACCESS_FULL). Reusing it
  // rather than adding a parallel flag keeps one definition of what a
  // viewer is — a viewer who is told they are a viewer in one place and
  // not another is the bug this avoids.
  if (!team.canInviteCandidates) {
    return { manageableRecruiterIds: [userId], isTeamWide: false };
  }

  return {
    manageableRecruiterIds: team.visibleRecruiterIds,
    isTeamWide: team.visibleRecruiterIds.length > 1,
  };
}

/**
 * Whether a posting owned by `ownerId` is within this access.
 *
 * Takes the already-loaded owner id rather than re-querying, so each route
 * keeps its own `select`/`include` shape and pays for exactly one extra
 * lookup (the team context) regardless of how much it loads.
 *
 * A null owner is never manageable: `Opportunity.submittedBy` is nullable
 * because admin-created listings have no recruiter behind them, and
 * `null === null` would otherwise hand every recruiter the applicants to
 * every admin-posted opportunity.
 */
export function canManageApplicantsOf(
  ownerId: string | null | undefined,
  access: ApplicantAccess
): boolean {
  if (!ownerId) return false;
  return access.manageableRecruiterIds.includes(ownerId);
}

/**
 * The Prisma filter for "postings whose applicants this user may manage",
 * for the list views that query by owner instead of checking one known row.
 */
export function manageableOpportunityFilter(access: ApplicantAccess): {
  submittedBy: { in: string[] };
} {
  return { submittedBy: { in: access.manageableRecruiterIds } };
}
