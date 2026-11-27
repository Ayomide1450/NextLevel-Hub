import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { sendRecruiterTeamInviteEmail } from "@/lib/email";
import { logError } from "@/lib/error-log";
import { normalizeEmailForDuplicateCheck } from "@/lib/validate-email";
import {
  generateTeamInviteToken,
  getTeamContext,
  isTeamInviteUsable,
  normalizeTeamAccessLevel,
  resolveVerifiedCompany,
  TEAM_ACCESS_FULL,
  teamInviteExpiryFromNow,
} from "@/lib/recruiter-team";

export const maxDuration = 30;

const MAX_TEAM_SIZE = 25;

function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

// GET /api/recruiter/team — current members and pending invitations.
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const company = await resolveVerifiedCompany(userId);
  if (!company.ok) {
    return NextResponse.json(
      {
        error:
          company.reason === "NOT_RECRUITER"
            ? "Only recruiter accounts have a team."
            : "Your company needs to be verified before you can add teammates.",
      },
      { status: 403 }
    );
  }

  const team = await getTeamContext(userId);

  const [members, invites] = await Promise.all([
    prisma.recruiterTeamMember.findMany({
      where: { ownerRecruiterId: company.ownerRecruiterId },
      orderBy: { createdAt: "asc" },
    }),
    prisma.recruiterTeamInvite.findMany({
      where: { ownerRecruiterId: company.ownerRecruiterId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
      select: { id: true, email: true, accessLevel: true, createdAt: true, expiresAt: true, status: true },
    }),
  ]);

  // Names/emails come from the User rows, not stored on the membership —
  // a teammate who changes their name should not show stale here.
  const users = await prisma.user.findMany({
    where: { id: { in: members.map((m) => m.memberUserId) } },
    select: { id: true, name: true, email: true },
  });
  const byId = new Map(users.map((u) => [u.id, u]));

  return NextResponse.json({
    companyName: company.companyName,
    canManageTeam: team.canManageTeam,
    canInviteCandidates: team.canInviteCandidates,
    members: members.map((m) => ({
      id: m.id,
      accessLevel: normalizeTeamAccessLevel(m.accessLevel) ?? m.accessLevel,
      createdAt: m.createdAt,
      name: byId.get(m.memberUserId)?.name ?? null,
      email: byId.get(m.memberUserId)?.email ?? "(removed account)",
    })),
    invites: invites
      .filter((i) => isTeamInviteUsable(i))
      .map((i) => ({ ...i, accessLevel: normalizeTeamAccessLevel(i.accessLevel) ?? i.accessLevel })),
  });
}

// POST /api/recruiter/team — { email, accessLevel? }
// Invites a colleague into this recruiter's workspace.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const company = await resolveVerifiedCompany(userId);
  if (!company.ok) {
    return NextResponse.json(
      {
        error:
          company.reason === "NOT_RECRUITER"
            ? "Only recruiter accounts can invite teammates."
            : "Your company needs to be verified before you can invite teammates.",
      },
      { status: 403 }
    );
  }

  // Only the workspace owner adds people. A member who could invite further
  // members could quietly grow access to a company's candidate reports
  // beyond anything the owner agreed to.
  const team = await getTeamContext(userId);
  if (!team.canManageTeam) {
    return NextResponse.json(
      { error: "Only the account that owns this workspace can invite teammates." },
      { status: 403 }
    );
  }

  const { allowed } = await checkRateLimit(`recruiter-team-invite:${userId}`, 20, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many invitations — please slow down." }, { status: 429 });

  const body = await request.json().catch(() => ({}));
  const email = normalizeEmailForDuplicateCheck(typeof body.email === "string" ? body.email : "");
  const accessLevel = normalizeTeamAccessLevel(body.accessLevel ?? TEAM_ACCESS_FULL);

  if (!looksLikeEmail(email)) return NextResponse.json({ error: "A valid email is required." }, { status: 400 });
  if (!accessLevel) {
    return NextResponse.json({ error: "Choose full access or view-only access." }, { status: 400 });
  }

  const memberCount = await prisma.recruiterTeamMember.count({
    where: { ownerRecruiterId: company.ownerRecruiterId },
  });
  if (memberCount >= MAX_TEAM_SIZE) {
    return NextResponse.json({ error: `A workspace can have up to ${MAX_TEAM_SIZE} teammates.` }, { status: 400 });
  }

  // Already on the team? Report it plainly rather than sending a second
  // invitation that will dead-end on "you're already a member".
  const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existingUser) {
    if (existingUser.id === company.ownerRecruiterId) {
      return NextResponse.json({ error: "That's you." }, { status: 400 });
    }
    const already = await prisma.recruiterTeamMember.findUnique({
      where: {
        ownerRecruiterId_memberUserId: {
          ownerRecruiterId: company.ownerRecruiterId,
          memberUserId: existingUser.id,
        },
      },
    });
    if (already) return NextResponse.json({ error: "They're already on your team." }, { status: 409 });
  }

  const pending = await prisma.recruiterTeamInvite.findFirst({
    where: { ownerRecruiterId: company.ownerRecruiterId, email, status: "PENDING" },
  });
  if (pending && isTeamInviteUsable(pending)) {
    return NextResponse.json({ error: "They already have a pending invitation." }, { status: 409 });
  }

  const inviter = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
  const token = generateTeamInviteToken();
  const expiresAt = teamInviteExpiryFromNow();

  const invite = await prisma.recruiterTeamInvite.create({
    data: {
      token,
      ownerRecruiterId: company.ownerRecruiterId,
      companyName: company.companyName,
      invitedByName: inviter?.name?.trim() || inviter?.email || "A colleague",
      email,
      accessLevel,
      expiresAt,
    },
  });

  const acceptUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? "https://www.nextlevelhub.xyz"}/recruiter/team/accept/${token}`;

  try {
    await sendRecruiterTeamInviteEmail(
      email,
      invite.invitedByName,
      company.companyName,
      acceptUrl,
      accessLevel
    );
  } catch (err) {
    logError("api/recruiter/team invite send", err);
    // Row kept so the owner can resend rather than retype.
    return NextResponse.json(
      { id: invite.id, emailSent: false, error: "Invitation created but the email didn't send — try again." },
      { status: 502 }
    );
  }

  return NextResponse.json({ id: invite.id, emailSent: true }, { status: 201 });
}
