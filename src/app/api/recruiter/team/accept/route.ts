import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";
import { isTeamInviteUsable } from "@/lib/recruiter-team";
import { normalizeEmailForDuplicateCheck } from "@/lib/validate-email";

export const maxDuration = 30;

// POST /api/recruiter/team/accept — { token }
//
// Joins the caller to the workspace the token belongs to. Requires a real,
// signed-in platform account: unlike the candidate invite, possession of
// this link grants nothing on its own, which is why there's no second
// factor. The membership is created against whoever is authenticated now.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) {
    // The page redirects to login and returns here, so this is a normal
    // step in the flow rather than a failure.
    return NextResponse.json({ error: "Please sign in to accept this invitation.", needsAuth: true }, { status: 401 });
  }

  const { allowed } = await checkRateLimit(`recruiter-team-accept:${userId}`, 20, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many attempts — please wait a moment." }, { status: 429 });

  const body = await request.json().catch(() => ({}));
  const token = typeof body.token === "string" ? body.token : "";
  if (!token) return NextResponse.json({ error: "This invitation link isn't valid." }, { status: 400 });

  const invite = await prisma.recruiterTeamInvite.findUnique({ where: { token } });
  if (!invite) return NextResponse.json({ error: "This invitation link isn't valid." }, { status: 404 });
  if (!isTeamInviteUsable(invite)) {
    return NextResponse.json(
      { error: "This invitation has expired or already been used. Ask your colleague to send a new one." },
      { status: 403 }
    );
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, email: true } });
  if (!user) return NextResponse.json({ error: "Account not found." }, { status: 404 });

  // The invite names an email. Requiring the signed-in account to match it
  // stops a forwarded link being used by someone the owner never invited —
  // the whole point of the invitation is that it's for one named person.
  if (normalizeEmailForDuplicateCheck(user.email) !== normalizeEmailForDuplicateCheck(invite.email)) {
    return NextResponse.json(
      {
        error: `This invitation was sent to ${invite.email}. Sign in with that account to accept it.`,
        wrongAccount: true,
      },
      { status: 403 }
    );
  }

  if (user.role !== "RECRUITER") {
    return NextResponse.json(
      {
        error:
          "This invitation is for a recruiter account. Create one with this email address first, then open this link again.",
        needsRecruiterAccount: true,
      },
      { status: 403 }
    );
  }

  if (userId === invite.ownerRecruiterId) {
    return NextResponse.json({ error: "You already own this workspace." }, { status: 400 });
  }

  try {
    // Idempotent: re-opening the link after accepting lands on the same
    // membership rather than erroring or duplicating.
    await prisma.recruiterTeamMember.upsert({
      where: {
        ownerRecruiterId_memberUserId: { ownerRecruiterId: invite.ownerRecruiterId, memberUserId: userId },
      },
      create: {
        ownerRecruiterId: invite.ownerRecruiterId,
        memberUserId: userId,
        accessLevel: invite.accessLevel,
      },
      update: { accessLevel: invite.accessLevel },
    });

    await prisma.recruiterTeamInvite.update({
      where: { id: invite.id },
      data: { status: "ACCEPTED", acceptedAt: new Date(), acceptedByUserId: userId },
    });

    return NextResponse.json({ joined: true, companyName: invite.companyName });
  } catch (err) {
    console.error("Recruiter team accept error:", err);
    logError("api/recruiter/team/accept", err);
    return NextResponse.json({ error: "Couldn't join that team. Please try again." }, { status: 502 });
  }
}
