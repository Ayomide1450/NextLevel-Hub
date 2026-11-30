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
 * Always read from the invite's OWNING recruiter, never from whichever
 * teammate happens to have triggered the send: the email speaks for the
 * company, and a member acting on the owner's invite must not redirect
 * candidate replies to themselves. (The same reason the reminder sweep, which
 * has no human actor at all, can use this unchanged.)
 *
 * Falls back to the owner's own account email when no company inbox is
 * configured, so a reply always reaches a human even before anyone fills that
 * field in. See Profile.companyReplyToEmail for why this is a Reply-To rather
 * than a custom From.
 */
export async function resolveCompanySender(ownerRecruiterId: string): Promise<CompanySender> {
  const owner = await prisma.user
    .findUnique({
      where: { id: ownerRecruiterId },
      select: { email: true, profile: { select: { companyReplyToEmail: true, companyLogoUrl: true } } },
    })
    .catch(() => null);

  return {
    replyTo: owner?.profile?.companyReplyToEmail?.trim() || owner?.email || NOTIFY_SUPPORT,
    logoUrl: owner?.profile?.companyLogoUrl?.trim() || null,
  };
}
