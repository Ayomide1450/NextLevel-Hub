import { prisma } from "@/lib/prisma";
import { NOTIFY_SUPPORT } from "@/lib/email-addresses";

export type CompanySender = {
  /** Where a candidate's reply should land. */
  replyTo: string;
  /** Company logo for the letterhead, or null to fall back to a monogram. */
  logoUrl: string | null;
};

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
      select: { email: true, profile: { select: { companyReplyToEmail: true, companyLogoUrl: true } } },
    });

    return {
      replyTo: owner?.profile?.companyReplyToEmail?.trim() || owner?.email || NOTIFY_SUPPORT,
      logoUrl: owner?.profile?.companyLogoUrl?.trim() || null,
    };
  } catch {
    // Fail-open: a sender lookup must never be the reason a candidate email
    // doesn't send. Support is the safe last resort.
    return { replyTo: NOTIFY_SUPPORT, logoUrl: null };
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
      select: { ownerRecruiterId: true },
    });
    return membership?.ownerRecruiterId ?? recruiterId;
  } catch {
    return recruiterId;
  }
}
