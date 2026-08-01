import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { sendApplicationStatusEmail } from "@/lib/email";
import { notifyApplicationStatusChanged } from "@/lib/application-notify";

const VALID_STATUSES = ["INTERESTED", "PREPARING", "APPLIED", "UNDER_REVIEW", "SHORTLISTED", "ASSESSMENT", "INTERVIEW", "FINAL_INTERVIEW", "OFFER", "REJECTED", "ACCEPTED"];
const NOTIFIABLE_STATUSES = ["INTERVIEW", "FINAL_INTERVIEW", "OFFER", "REJECTED"] as const;
// Bulk actions only ever operate on the current paginated slice shown to the
// recruiter (see the applicants page's PAGE_SIZE), so this is a generous
// ceiling, not a soft limit expected to actually bind in practice.
const MAX_BATCH = 200;

// POST /api/recruiter/applications/bulk-update — { applicationIds: string[], status, candidateMessage? }
// Single-transaction sibling to /api/recruiter/applications/[id]/update —
// that route being called once per applicant (N parallel fetches from the
// browser, see the old KanbanBoard "Reject all") is what this replaces.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { applicationIds, status, candidateMessage } = await request.json().catch(() => ({}));
  if (!Array.isArray(applicationIds) || applicationIds.length === 0) {
    return NextResponse.json({ error: "applicationIds must be a non-empty array" }, { status: 400 });
  }
  if (applicationIds.length > MAX_BATCH) {
    return NextResponse.json({ error: `Can't update more than ${MAX_BATCH} applications at once` }, { status: 400 });
  }
  if (!VALID_STATUSES.includes(status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  // Ownership check up front, same rule as the single-application route:
  // a recruiter can only manage applicants for opportunities THEY posted.
  // Only the applications that actually belong to this recruiter get
  // updated — an id slipped in for someone else's posting is silently
  // dropped rather than failing the whole batch.
  const applications = await prisma.application.findMany({
    where: { id: { in: applicationIds }, opportunity: { submittedBy: userId } },
    include: { opportunity: { select: { title: true, organization: true } }, user: { select: { name: true, email: true } } },
  });
  if (applications.length === 0) {
    return NextResponse.json({ error: "None of those applications belong to you" }, { status: 403 });
  }

  await prisma.application.updateMany({
    where: { id: { in: applications.map((a) => a.id) } },
    data: { status },
  });

  // Sequential, not Promise.all — this is a real transition affecting up to
  // MAX_BATCH candidates in one request, and in practice bulk actions only
  // ever run against the current page (well under 100), so sequential
  // sending stays comfortably fast without risking the same rate-limit
  // pressure the old N-parallel-client-fetch approach had.
  const notifiable = (NOTIFIABLE_STATUSES as readonly string[]).includes(status);
  for (const app of applications) {
    if (app.status === status) continue; // no real transition, nothing to notify
    notifyApplicationStatusChanged(app.userId, app.opportunity.title, app.opportunity.organization, status);
    if (notifiable) {
      await sendApplicationStatusEmail(
        app.user.email,
        app.user.name || "there",
        app.opportunity.title,
        app.opportunity.organization,
        status as (typeof NOTIFIABLE_STATUSES)[number],
        candidateMessage ?? null
      ).catch(() => {});
    }
  }

  return NextResponse.json({ updated: applications.length });
}
