import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { logAuditEvent } from "@/lib/audit-trail";
import { updateCandidateEmbedding } from "@/lib/candidate-search";

// PATCH /api/account — updates the Profile (gender, phone, country, education,
// careerInterests, portfolioUrl, linkedinUrl, discoverableByRecruiters, and for
// recruiter accounts company/companyLogoUrl) for the signed-in user. name and
// email are both locked post-signup — enforced here, not just hidden in the
// UI, so a direct API call can't bypass that decision either.
export async function PATCH(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const {
    gender,
    phone,
    country,
    education,
    careerInterests,
    portfolioUrl,
    linkedinUrl,
    discoverableByRecruiters,
    company,
    companyLogoUrl,
    companyReplyToEmail,
  } = await request.json();

  // Where candidate replies to company-sent emails land (see
  // Profile.companyReplyToEmail). Validated rather than trusted: this value
  // ends up in a Reply-To header, so a newline or a bare non-address would
  // either break the header or silently strand every reply. An empty string
  // clears it back to the account-email fallback.
  let replyTo: string | null | undefined;
  if (typeof companyReplyToEmail === "string") {
    const trimmed = companyReplyToEmail.trim();
    if (trimmed === "") {
      replyTo = null;
    } else if (/^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]+$/.test(trimmed)) {
      replyTo = trimmed;
    } else {
      return NextResponse.json({ error: "That doesn't look like a valid email address." }, { status: 400 });
    }
  }
  // careerInterests must be an array (Prisma String[] can't take undefined on create,
  // and we want an explicit [] rather than silently keeping a stale value on update).
  const interests = Array.isArray(careerInterests) ? careerInterests : [];

  const profile = await prisma.profile.upsert({
    where: { userId },
    update: { gender, phone, country, education, careerInterests: interests, portfolioUrl, linkedinUrl, discoverableByRecruiters, company, companyLogoUrl, ...(replyTo !== undefined ? { companyReplyToEmail: replyTo } : {}) },
    create: { userId, gender, phone, country, education, careerInterests: interests, portfolioUrl, linkedinUrl, discoverableByRecruiters, company, companyLogoUrl, companyReplyToEmail: replyTo ?? null },
  });

  // Fire-and-forget — keeps recruiter search relevance current whenever
  // education/interests change or discoverability is turned on.
  updateCandidateEmbedding(userId).catch(() => {});

  return NextResponse.json({ profile });
}

// DELETE /api/account — deletes the signed-in user and everything they own.
// Every child relation (Profile, Application, SavedOpportunity, Resume,
// CoverLetter, AiChat, Notification, Account, Session, PasswordResetToken)
// now has onDelete: Cascade in schema.prisma, so this single delete is enough
// — no manual cleanup ordering needed. Requires `npx prisma db push` to have
// been run after that schema change for the DB to actually enforce it.
export async function DELETE(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });

  // Same reasoning as recruiter suspension: an account being deleted
  // shouldn't leave already-published listings live with no accountable
  // owner at all. Moves them back to PENDING for admin re-review rather
  // than silently keeping or silently deleting content that might still
  // be legitimate.
  await prisma.opportunity.updateMany({
    where: { submittedBy: userId, status: "PUBLISHED" },
    data: { status: "PENDING" },
  });

  // Awaited (unlike most audit calls elsewhere, which are fire-and-forget)
  // and logged BEFORE the delete — this is the single most dispute-prone
  // action in the whole audit trail, worth the extra guarantee that it's
  // actually durable before the function returns.
  if (user) await logAuditEvent({ userId, userEmail: user.email, action: "ACCOUNT_DELETED", request });

  await prisma.user.delete({ where: { id: userId } });

  return NextResponse.json({ message: "Account deleted." });
}
