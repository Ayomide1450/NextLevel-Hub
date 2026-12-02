import { NextResponse } from "next/server";
import { Prisma, ApplicationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getApplicantAccess, canManageApplicantsOf } from "@/lib/recruiter-applicant-access";
import { toCsv, csvResponse } from "@/lib/csv";
import { PIPELINE_COLUMNS } from "@/app/recruiter/(dashboard)/applicants/[opportunityId]/pipeline";
import { checkRateLimit } from "@/lib/rate-limit";

// GET /api/recruiter/applicants/[opportunityId]/export?status=&gender=&sort=
// Unlike the applicants page itself, this deliberately has no take/cursor —
// the whole point of an export is "everyone who matches these filters," not
// just the current 50-row page. take: 5000 is a sanity ceiling, not a real
// product limit at anything close to today's volume.
export async function GET(request: Request, { params }: { params: Promise<{ opportunityId: string }> }) {
  const { opportunityId } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const opportunity = await prisma.opportunity.findUnique({ where: { id: opportunityId }, select: { title: true, submittedBy: true } });
  const access = await getApplicantAccess(userId);
  if (!opportunity || !canManageApplicantsOf(opportunity.submittedBy, access)) {
    return NextResponse.json({ error: "Forbidden — you can only export applicants for postings in your workspace." }, { status: 403 });
  }

  const { allowed, retryAfterMs } = await checkRateLimit(`applicants-export:${userId}`, 10, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're exporting too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status") ?? "";
  const gender = searchParams.get("gender") ?? "";
  const q = searchParams.get("q")?.trim() ?? "";
  const sort = searchParams.get("sort") === "recent" ? "recent" : "match";
  const statusGroup = status ? PIPELINE_COLUMNS.find((c) => c.key === status) : undefined;

  // Combined into one Prisma.UserWhereInput — see the applicants page's own
  // comment for why gender and q can't each be their own `user:` spread.
  const userWhere: Prisma.UserWhereInput = {
    ...(gender ? { profile: { gender } } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" as const } },
            { email: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const where: Prisma.ApplicationWhereInput = {
    opportunityId,
    ...(statusGroup ? { status: { in: statusGroup.statuses as unknown as ApplicationStatus[] } } : {}),
    ...(Object.keys(userWhere).length > 0 ? { user: userWhere } : {}),
  };
  const orderBy: Prisma.ApplicationOrderByWithRelationInput[] =
    sort === "recent"
      ? [{ updatedAt: "desc" }, { id: "desc" }]
      : [{ matchScore: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }, { id: "desc" }];

  const applications = await prisma.application.findMany({
    where,
    include: { user: { select: { name: true, email: true, profile: { select: { gender: true } } } } },
    orderBy,
    take: 5000,
  });

  const csv = toCsv(
    applications.map((a) => ({
      name: a.user.name || a.user.email,
      email: a.user.email,
      gender: a.user.profile?.gender ?? "",
      status: a.status,
      matchScore: a.matchScore ?? "",
      tags: a.tags.join("; "),
      interviewRound: a.interviewRound,
      interviewScheduledAt: a.interviewScheduledAt ? a.interviewScheduledAt.toISOString() : "",
      recruiterNotes: a.recruiterNotes ?? "",
      updatedAt: a.updatedAt.toISOString(),
    })),
    ["name", "email", "gender", "status", "matchScore", "tags", "interviewRound", "interviewScheduledAt", "recruiterNotes", "updatedAt"]
  );

  const safeTitle = opportunity.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase().slice(0, 60);
  return csvResponse(`applicants-${safeTitle}-${new Date().toISOString().slice(0, 10)}.csv`, csv);
}
