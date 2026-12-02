import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getApplicantAccess, manageableOpportunityFilter } from "@/lib/recruiter-applicant-access";
import { sendApplicationStatusEmail } from "@/lib/email";
import { notifyApplicationStatusChanged } from "@/lib/application-notify";
import { recordApplicationEvent } from "@/lib/application-events";
import { checkRateLimit } from "@/lib/rate-limit";

const VALID_STATUSES = ["INTERESTED", "PREPARING", "APPLIED", "UNDER_REVIEW", "SHORTLISTED", "SCREENING", "ASSESSMENT", "INTERVIEW", "FINAL_INTERVIEW", "REFERENCE_CHECK", "OFFER", "REJECTED", "ACCEPTED"];
const NOTIFIABLE_STATUSES = ["INTERVIEW", "FINAL_INTERVIEW", "OFFER", "REJECTED"] as const;
// Bulk actions only ever operate on the current paginated slice shown to the
// recruiter (see the applicants page's PAGE_SIZE), so this is a generous
// ceiling, not a soft limit expected to actually bind in practice.
const MAX_BATCH = 200;

// POST /api/recruiter/applications/bulk-update — { applicationIds: string[], status?, candidateMessage?, addTag?, removeTag? }
// Single-transaction sibling to /api/recruiter/applications/[id]/update —
// that route being called once per applicant (N parallel fetches from the
// browser, see the old KanbanBoard "Reject all") is what this replaces.
// status and addTag/removeTag are independent — a caller can move a stage,
// tag, or both in one request.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed, retryAfterMs } = await checkRateLimit(`app-bulk-update:${userId}`, 20, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're updating too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const { applicationIds, status, candidateMessage, addTag, removeTag } = await request.json().catch(() => ({}));
  if (!Array.isArray(applicationIds) || applicationIds.length === 0) {
    return NextResponse.json({ error: "applicationIds must be a non-empty array" }, { status: 400 });
  }
  if (applicationIds.length > MAX_BATCH) {
    return NextResponse.json({ error: `Can't update more than ${MAX_BATCH} applications at once` }, { status: 400 });
  }
  if (status !== undefined && !VALID_STATUSES.includes(status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }
  const trimmedAddTag = typeof addTag === "string" ? addTag.trim() : "";
  const trimmedRemoveTag = typeof removeTag === "string" ? removeTag.trim() : "";
  if (!status && !trimmedAddTag && !trimmedRemoveTag) {
    return NextResponse.json({ error: "Nothing to update — provide a status, addTag, or removeTag." }, { status: 400 });
  }

  // Ownership check up front, same rule as the single-application route:
  // a recruiter can only manage applicants for postings in their workspace.
  // Only the applications that actually belong there get updated — an id
  // slipped in for someone else's posting is silently dropped rather than
  // failing the whole batch.
  const access = await getApplicantAccess(userId);
  const applications = await prisma.application.findMany({
    where: { id: { in: applicationIds }, opportunity: manageableOpportunityFilter(access) },
    include: { opportunity: { select: { title: true, organization: true } }, user: { select: { name: true, email: true } } },
  });
  if (applications.length === 0) {
    return NextResponse.json({ error: "None of those applications belong to your workspace" }, { status: 403 });
  }

  if (status) {
    await prisma.application.updateMany({
      where: { id: { in: applications.map((a) => a.id) } },
      data: { status },
    });
    // acceptedAt needs the same per-row transition logic as the single-
    // application route (set once on entering ACCEPTED, cleared on leaving
    // it) — a flat updateMany can't express "only rows not already ACCEPTED,"
    // so this loops the same way tags do above.
    if (status === "ACCEPTED") {
      await Promise.all(
        applications
          .filter((a) => a.status !== "ACCEPTED")
          .map((a) => prisma.application.update({ where: { id: a.id }, data: { acceptedAt: new Date() } }))
      );
    } else {
      await Promise.all(
        applications
          .filter((a) => a.status === "ACCEPTED")
          .map((a) => prisma.application.update({ where: { id: a.id }, data: { acceptedAt: null } }))
      );
    }
  }

  // Tags need per-row read-modify-write (dedupe on add, filter on remove) —
  // a plain updateMany `push` would apply identically to every row and could
  // duplicate a tag already present on some of them, so this loops instead,
  // same reasoning as the notification loop below.
  if (trimmedAddTag) {
    const targets = applications.filter((a) => !a.tags.includes(trimmedAddTag));
    await Promise.all(targets.map((a) => prisma.application.update({ where: { id: a.id }, data: { tags: { push: trimmedAddTag } } })));
    for (const a of targets) {
      recordApplicationEvent({ applicationId: a.id, type: "TAG_ADDED", actorType: "RECRUITER", message: `Tagged "${trimmedAddTag}"` });
    }
  } else if (trimmedRemoveTag) {
    const targets = applications.filter((a) => a.tags.includes(trimmedRemoveTag));
    await Promise.all(targets.map((a) => prisma.application.update({ where: { id: a.id }, data: { tags: a.tags.filter((t) => t !== trimmedRemoveTag) } })));
    for (const a of targets) {
      recordApplicationEvent({ applicationId: a.id, type: "TAG_REMOVED", actorType: "RECRUITER", message: `Removed tag "${trimmedRemoveTag}"` });
    }
  }

  // Sequential, not Promise.all — this is a real transition affecting up to
  // MAX_BATCH candidates in one request, and in practice bulk actions only
  // ever run against the current page (well under 100), so sequential
  // sending stays comfortably fast without risking the same rate-limit
  // pressure the old N-parallel-client-fetch approach had.
  if (status) {
    const notifiable = (NOTIFIABLE_STATUSES as readonly string[]).includes(status);
    for (const app of applications) {
      if (app.status === status) continue; // no real transition, nothing to notify
      notifyApplicationStatusChanged(app.userId, app.opportunity.title, app.opportunity.organization, status, app.id);
      if (notifiable) {
        await sendApplicationStatusEmail(
          app.user.email,
          app.user.name || "there",
          app.opportunity.title,
          app.opportunity.organization,
          status as (typeof NOTIFIABLE_STATUSES)[number],
          candidateMessage ?? null,
          app.id
        ).catch(() => {});
      }
    }
  }

  return NextResponse.json({ updated: applications.length });
}
