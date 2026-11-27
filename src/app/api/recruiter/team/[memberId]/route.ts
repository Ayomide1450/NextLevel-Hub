import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { getTeamContext, normalizeTeamAccessLevel, resolveVerifiedCompany } from "@/lib/recruiter-team";

export const maxDuration = 30;

export async function PATCH(request: Request, { params }: { params: Promise<{ memberId: string }> }) {
  const { memberId } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const company = await resolveVerifiedCompany(userId);
  if (!company.ok) {
    return NextResponse.json(
      {
        error:
          company.reason === "NOT_RECRUITER"
            ? "Only recruiter accounts have a team."
            : "Your company needs to be verified before you can manage teammates.",
      },
      { status: 403 }
    );
  }

  const team = await getTeamContext(userId);
  if (!team.canManageTeam) {
    return NextResponse.json({ error: "Only the workspace owner can change team access." }, { status: 403 });
  }

  const { allowed } = await checkRateLimit(`recruiter-team-update:${userId}`, 30, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many changes — please slow down." }, { status: 429 });

  const body = await request.json().catch(() => ({}));
  const accessLevel = normalizeTeamAccessLevel(body.accessLevel);
  if (!accessLevel) {
    return NextResponse.json({ error: "Choose full access or view-only access." }, { status: 400 });
  }

  const updated = await prisma.recruiterTeamMember.updateMany({
    where: { id: memberId, ownerRecruiterId: company.ownerRecruiterId },
    data: { accessLevel },
  });
  if (updated.count === 0) return NextResponse.json({ error: "Team member not found." }, { status: 404 });

  return NextResponse.json({ id: memberId, accessLevel });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ memberId: string }> }) {
  const { memberId } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const company = await resolveVerifiedCompany(userId);
  if (!company.ok) {
    return NextResponse.json(
      {
        error:
          company.reason === "NOT_RECRUITER"
            ? "Only recruiter accounts have a team."
            : "Your company needs to be verified before you can manage teammates.",
      },
      { status: 403 }
    );
  }

  const team = await getTeamContext(userId);
  if (!team.canManageTeam || team.ownerRecruiterId !== company.ownerRecruiterId) {
    return NextResponse.json({ error: "Only the workspace owner can remove teammates." }, { status: 403 });
  }

  const { allowed } = await checkRateLimit(`recruiter-team-update:${userId}`, 30, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many changes — please slow down." }, { status: 429 });

  const removed = await prisma.recruiterTeamMember.deleteMany({
    where: { id: memberId, ownerRecruiterId: company.ownerRecruiterId },
  });
  if (removed.count === 0) return NextResponse.json({ error: "Team member not found." }, { status: 404 });

  return NextResponse.json({ id: memberId, removed: true });
}
