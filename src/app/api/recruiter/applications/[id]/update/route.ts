import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getApplicantAccess, canManageApplicantsOf } from "@/lib/recruiter-applicant-access";
import { sendApplicationStatusEmail } from "@/lib/email";
import { notifyApplicationStatusChanged } from "@/lib/application-notify";
import { recordApplicationEvent } from "@/lib/application-events";
import { checkRateLimit } from "@/lib/rate-limit";

const VALID_STATUSES = ["INTERESTED", "PREPARING", "APPLIED", "UNDER_REVIEW", "SHORTLISTED", "SCREENING", "ASSESSMENT", "INTERVIEW", "FINAL_INTERVIEW", "REFERENCE_CHECK", "OFFER", "REJECTED", "ACCEPTED"];
const NOTIFIABLE_STATUSES = ["INTERVIEW", "FINAL_INTERVIEW", "OFFER", "REJECTED"] as const;

// POST /api/recruiter/applications/[id]/update — { status?, recruiterNotes?, candidateMessage?, interviewScore? }
// Only someone in the posting owner's workspace can manage it — resolved
// through getApplicantAccess, not just "any recruiter." That's the posting's
// own recruiter plus their full-access teammates; see
// recruiter-applicant-access.ts for why a VIEWER is excluded here.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({ where: { id }, include: { opportunity: true, user: { select: { name: true, email: true } } } });
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const access = await getApplicantAccess(userId);
  if (!canManageApplicantsOf(application.opportunity.submittedBy, access)) {
    return NextResponse.json({ error: "Forbidden — you can only manage applicants for postings in your workspace." }, { status: 403 });
  }

  const { allowed, retryAfterMs } = await checkRateLimit(`app-update:${userId}`, 60, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're updating too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const { status, recruiterNotes, candidateMessage, interviewScore, tags } = await request.json();
  const data: Record<string, unknown> = {};
  if (status !== undefined) {
    if (!VALID_STATUSES.includes(status)) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    data.status = status;
    // Dedicated timestamp for time-to-hire analytics (src/lib/hiring-metrics.ts)
    // — set once on the actual transition into ACCEPTED, cleared if later
    // moved back out, deliberately not reusing updatedAt (see that field's
    // schema comment for why).
    if (status === "ACCEPTED" && application.status !== "ACCEPTED") data.acceptedAt = new Date();
    else if (status !== "ACCEPTED" && application.status === "ACCEPTED") data.acceptedAt = null;
  }
  if (recruiterNotes !== undefined) data.recruiterNotes = recruiterNotes;
  if (candidateMessage !== undefined) data.candidateMessage = candidateMessage;
  if (tags !== undefined) {
    if (!Array.isArray(tags)) return NextResponse.json({ error: "tags must be an array" }, { status: 400 });
    data.tags = tags.map((t: string) => String(t).trim()).filter(Boolean);
  }
  if (interviewScore !== undefined) {
    const n = Number(interviewScore);
    if (Number.isNaN(n) || n < 1 || n > 10) return NextResponse.json({ error: "Score must be 1-10." }, { status: 400 });
    data.interviewScore = n;
  }

  const updated = await prisma.application.update({ where: { id }, data });

  // tags here is a full replace (used by the single-tag "×" remove button
  // on an applicant's card), not add/remove semantics like the bulk route —
  // diff old vs new to know what actually changed for the timeline.
  if (Array.isArray(data.tags)) {
    const before = application.tags;
    const after = data.tags as string[];
    for (const t of after.filter((t) => !before.includes(t))) {
      recordApplicationEvent({ applicationId: id, type: "TAG_ADDED", actorType: "RECRUITER", message: `Tagged "${t}"` });
    }
    for (const t of before.filter((t) => !after.includes(t))) {
      recordApplicationEvent({ applicationId: id, type: "TAG_REMOVED", actorType: "RECRUITER", message: `Removed tag "${t}"` });
    }
  }

  // Notify the candidate on a real status transition — not on every save
  // (e.g. just editing recruiterNotes shouldn't notify anyone). Email is
  // still reserved for the 4 statuses that genuinely warrant an inbox ping;
  // the in-app notification covers all 11, since every real pipeline move
  // is worth knowing about even if it doesn't rise to email-worthy.
  if (status && status !== application.status) {
    notifyApplicationStatusChanged(application.userId, application.opportunity.title, application.opportunity.organization, status, id);
    if ((NOTIFIABLE_STATUSES as readonly string[]).includes(status)) {
      sendApplicationStatusEmail(
        application.user.email,
        application.user.name || "there",
        application.opportunity.title,
        application.opportunity.organization,
        status as "INTERVIEW" | "FINAL_INTERVIEW" | "OFFER" | "REJECTED",
        candidateMessage ?? application.candidateMessage,
        id
      ).catch(() => {});
    }
  }

  return NextResponse.json(updated);
}
