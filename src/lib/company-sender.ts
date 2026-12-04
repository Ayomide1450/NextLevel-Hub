import { prisma } from "@/lib/prisma";
import { NOTIFY_SUPPORT } from "@/lib/email-addresses";

export type CompanySender = {
  /** Where a candidate's reply should land. */
  replyTo: string;
  /** Company logo for the letterhead, or null to fall back to a monogram. */
  logoUrl: string | null;
  /**
   * The workspace's VERIFIED company name, or null when none is on file.
   *
   * This is the only name this platform has any basis for putting in a From
   * header, and the reason it exists is a real incident: an invite minted from
   * a job application was stamped with `Opportunity.organization` — free text
   * the recruiter typed into a posting, never verified by anyone — and that
   * string became the From display name, the letterhead and the signature on
   * mail sent from our domain. A recruiter whose own company is X, holding a
   * posting for Y, emailed a candidate as Y. Generalised, it is an
   * impersonation vector: post a job as any organisation, then send that
   * organisation's mail from our sending domain.
   *
   * Null means "fall back to the name the record carries" — never substitute
   * an unverified name here, and never invent one.
   */
  companyName: string | null;
};

/**
 * The company name to put in front of a candidate: the verified one if the
 * workspace has it, else whatever name the record was stamped with.
 *
 * Exists so the precedence is stated once. Several rows carry a `companyName`
 * that was copied at creation time, and at least one path copied an
 * unverified string into it — so the stored name is a fallback, not the
 * source of truth, and applying that rule inline at each of the ten send
 * sites is how nine of them stay right and one drifts.
 */
export function brandedCompanyName(
  sender: Pick<CompanySender, "companyName">,
  recorded: string
): string {
  return sender.companyName?.trim() || recorded;
}

/**
 * Resolves the identity a candidate-facing email is sent under — the reply
 * address and the letterhead logo.
 *
 * Always read from the WORKSPACE OWNER, never from the individual recruiter
 * whose row the email hangs off: the email speaks for the company. An invite
 * is stamped with whoever created it, so a teammate's invite carries their id
 * (see interview-invites/route.ts) — resolving that id directly meant replies
 * went to that person's own account email instead of the company inbox the
 * owner configured. Members don't set Profile.companyReplyToEmail (only the
 * owner does), so this is the difference between "hello@company" and
 * "aabimbola@company".
 *
 * Falls back to the owner's own account email when no company inbox is
 * configured, so a reply always reaches a human even before anyone fills that
 * field in. See Profile.companyReplyToEmail for why this is a Reply-To rather
 * than a custom From.
 */
export async function resolveCompanySender(recruiterId: string): Promise<CompanySender> {
  try {
    const ownerId = await resolveWorkspaceOwnerId(recruiterId);
    const owner = await prisma.user.findUnique({
      where: { id: ownerId },
      select: {
        email: true,
        profile: {
          select: {
            companyReplyToEmail: true,
            companyLogoUrl: true,
            company: true,
            companyVerified: true,
          },
        },
      },
    });

    return {
      replyTo: owner?.profile?.companyReplyToEmail?.trim() || owner?.email || NOTIFY_SUPPORT,
      logoUrl: owner?.profile?.companyLogoUrl?.trim() || null,
      // Gated on companyVerified, not merely on the field being filled in:
      // Profile.company is self-asserted until someone reviews it, and an
      // unreviewed string is exactly what this field exists to keep out of
      // candidate-facing mail.
      companyName: owner?.profile?.companyVerified
        ? owner.profile.company?.trim() || null
        : null,
    };
  } catch {
    // Fail-open: a sender lookup must never be the reason a candidate email
    // doesn't send. Support is the safe last resort.
    return { replyTo: NOTIFY_SUPPORT, logoUrl: null, companyName: null };
  }
}

/**
 * The workspace owner for a recruiter: themselves if they own one (owner wins,
 * mirroring getTeamContext), else whoever invited them into a workspace, else
 * themselves for a recruiter with no team at all.
 *
 * Swallows errors and falls back to the caller's own id so this never turns a
 * notification into a failure — same fail-open posture as the rest of the
 * candidate-email path.
 *
 * The `orderBy` is load-bearing, not tidiness. Someone can sit on more than
 * one workspace, and an unordered `findFirst` lets Postgres return whichever
 * row it likes — so the company a candidate's email appears to come from
 * could differ between two sends with nothing having changed. Oldest
 * membership wins, which is at least stable and explicable.
 */
async function resolveWorkspaceOwnerId(recruiterId: string): Promise<string> {
  try {
    const owns = await prisma.recruiterTeamMember.findFirst({
      where: { ownerRecruiterId: recruiterId },
      select: { memberUserId: true },
    });
    if (owns) return recruiterId;

    const membership = await prisma.recruiterTeamMember.findFirst({
      where: { memberUserId: recruiterId },
      orderBy: { createdAt: "asc" },
      select: { ownerRecruiterId: true },
    });
    return membership?.ownerRecruiterId ?? recruiterId;
  } catch {
    return recruiterId;
  }
}
