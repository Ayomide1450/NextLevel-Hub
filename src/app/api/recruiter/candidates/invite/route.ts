import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getApplicantAccess, canManageApplicantsOf } from "@/lib/recruiter-applicant-access";
import { sendCandidateInviteEmail } from "@/lib/email";
import { notifyCandidateInvite } from "@/lib/application-notify";
import { checkRateLimit } from "@/lib/rate-limit";

// POST /api/recruiter/candidates/invite — { candidateUserId, opportunityId, message? }
// Deliberately a single one-shot "invite to apply" action, not open-ended
// messaging to a stranger — see CandidateInvite's schema comment for why.
// Gated to APPROVED recruiters and rate-limited — sends a real email to the
// candidate, so an unverified/compromised account script-inviting candidates
// in bulk is effectively an email bomb otherwise.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const requester = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, profile: { select: { verificationStatus: true } } } });
  if (!requester || requester.role !== "RECRUITER") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (requester.profile?.verificationStatus !== "APPROVED") {
    return NextResponse.json({ error: "Your company must be verified before you can invite candidates." }, { status: 403 });
  }

  const { allowed, retryAfterMs } = await checkRateLimit(`candidate-invite:${userId}`, 10, 60 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're sending invites too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const { candidateUserId, opportunityId, message } = await request.json().catch(() => ({}));
  if (!candidateUserId || !opportunityId) {
    return NextResponse.json({ error: "candidateUserId and opportunityId are required" }, { status: 400 });
  }

  const opportunity = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
  const access = await getApplicantAccess(userId);
  if (!opportunity || !canManageApplicantsOf(opportunity.submittedBy, access)) {
    return NextResponse.json({ error: "Forbidden — you can only invite candidates to postings in your workspace." }, { status: 403 });
  }
  if (opportunity.applicationMethod !== "INTERNAL" || opportunity.status !== "PUBLISHED") {
    return NextResponse.json({ error: "This listing isn't open for on-platform invites." }, { status: 400 });
  }

  const candidate = await prisma.profile.findUnique({
    where: { userId: candidateUserId },
    select: { discoverableByRecruiters: true, user: { select: { name: true, email: true } } },
  });
  if (!candidate?.discoverableByRecruiters) {
    return NextResponse.json({ error: "This candidate isn't discoverable right now." }, { status: 404 });
  }

  const existing = await prisma.application.findFirst({ where: { userId: candidateUserId, opportunityId } });
  if (existing) {
    return NextResponse.json({ error: "This candidate has already applied to this listing." }, { status: 400 });
  }

  const invite = await prisma.candidateInvite.upsert({
    where: { opportunityId_candidateUserId: { opportunityId, candidateUserId } },
    update: { message: message || null }, // re-inviting refreshes the message rather than erroring
    create: { opportunityId, candidateUserId, recruiterId: userId, message: message || null },
  });

  const appUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";
  sendCandidateInviteEmail(
    candidate.user.email,
    candidate.user.name || "there",
    opportunity.title,
    opportunity.organization,
    `${appUrl}/app/opportunities/${opportunityId}`,
    message
  ).catch(() => {});
  notifyCandidateInvite(candidateUserId, opportunity.organization, opportunity.title);

  return NextResponse.json({ invite });
}
