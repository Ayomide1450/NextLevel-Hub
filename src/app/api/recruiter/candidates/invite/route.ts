import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { sendCandidateInviteEmail } from "@/lib/email";
import { notifyCandidateInvite } from "@/lib/application-notify";

// POST /api/recruiter/candidates/invite — { candidateUserId, opportunityId, message? }
// Deliberately a single one-shot "invite to apply" action, not open-ended
// messaging to a stranger — see CandidateInvite's schema comment for why.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { candidateUserId, opportunityId, message } = await request.json().catch(() => ({}));
  if (!candidateUserId || !opportunityId) {
    return NextResponse.json({ error: "candidateUserId and opportunityId are required" }, { status: 400 });
  }

  const opportunity = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
  if (!opportunity || opportunity.submittedBy !== userId) {
    return NextResponse.json({ error: "Forbidden — you can only invite candidates to your own postings." }, { status: 403 });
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
