import { NextResponse } from "next/server";
import { OpportunityCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { assertValidDeletionTransition, buildDeletionUpdate, InvalidDeletionTransition, NEVER_LIVE_STATUSES } from "@/lib/deletion-workflow";
import { logAdminAction } from "@/lib/admin-audit";
import { updateOpportunityEmbedding } from "@/lib/vector-search";
import { logError } from "@/lib/error-log";
import { looksLikeDirectImageUrl } from "@/lib/validate-image-url";
import { rehostExternalOpportunityImage } from "@/lib/supabase";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const opportunity = await prisma.opportunity.findUnique({ where: { id } });
  if (!opportunity) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Anything not yet live (AI drafts awaiting review, a recruiter's pending
  // submission, or a rejected/deleted listing) is only visible to an admin
  // or to the recruiter who submitted it — never to an anonymous/public
  // caller. Published opportunities have their own dedicated public page
  // (src/app/opportunities/[id]/page.tsx); this JSON endpoint has no such
  // status filter of its own, so without this check anyone with (or
  // guessing) an id could read a recruiter's not-yet-approved submission.
  if (opportunity.status !== "PUBLISHED") {
    const session = await auth();
    const isAdmin = (session?.user as { accountType?: string } | undefined)?.accountType === "admin";
    const isSubmitter = !!opportunity.submittedBy && session?.user?.id === opportunity.submittedBy;
    if (!isAdmin && !isSubmitter) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
  }

  // Only meaningful for INTERNAL listings, and only actually consumed by the
  // recruiter/admin edit forms — harmless (and cheap) to include for
  // everyone else, since it's just an empty array for anything else.
  const screeningQuestions = await prisma.screeningQuestion.findMany({
    where: { opportunityId: id },
    orderBy: { order: "asc" },
    select: { question: true },
  });

  return NextResponse.json({ ...opportunity, screeningQuestions: screeningQuestions.map((q) => q.question) });
}

// Admin-only (STAFF+): update an opportunity's editorial content. Explicitly
// whitelisted rather than spreading the request body — status/deletedAt/the
// deletion-approval-chain columns must only ever change through the
// dedicated DELETE (request) / approve-deletion / recommend-deletion routes,
// which enforce the STAFF-requests -> MANAGER-recommends -> MASTER-approves
// chain. A plain `...body` spread here would let any STAFF admin set
// `status: "DELETED"` directly through this route and skip that chain
// entirely — the exact unilateral deletion the chain exists to prevent.
const EDITABLE_FIELDS = [
  "title",
  "organization",
  "description",
  "category",
  "destinationCountry",
  "remote",
  "funding",
  "applicationMethod",
  "applyUrl",
  "eligibility",
  "eligibleCountries",
  "howToApply",
  "documentsNeeded",
  "benefits",
  "imageUrl",
  "salaryCurrency",
  "salaryPeriod",
  "requiredSkills",
  "tags",
] as const;

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const data: Record<string, unknown> = { deadline: body.deadline ? new Date(body.deadline) : null };
  for (const field of EDITABLE_FIELDS) {
    if (field in body) data[field] = body[field];
  }

  // salaryMin/Max come from a controlled text input as strings — handled
  // separately from the plain-passthrough EDITABLE_FIELDS above (same
  // reasoning as deadline's Date conversion) since the Int columns need
  // explicit numeric coercion, not a raw string assignment.
  if ("salaryMin" in body) data.salaryMin = body.salaryMin === "" || body.salaryMin == null ? null : Number(body.salaryMin);
  if ("salaryMax" in body) data.salaryMax = body.salaryMax === "" || body.salaryMax == null ? null : Number(body.salaryMax);
  if (typeof data.salaryMin === "number" && !Number.isFinite(data.salaryMin)) {
    return NextResponse.json({ error: "Minimum salary must be a number." }, { status: 400 });
  }
  if (typeof data.salaryMax === "number" && !Number.isFinite(data.salaryMax)) {
    return NextResponse.json({ error: "Maximum salary must be a number." }, { status: 400 });
  }
  if (typeof data.salaryMin === "number" && typeof data.salaryMax === "number" && data.salaryMin > data.salaryMax) {
    return NextResponse.json({ error: "Minimum salary can't be greater than maximum." }, { status: 400 });
  }
  if (Array.isArray(data.requiredSkills)) {
    data.requiredSkills = data.requiredSkills.map((s) => String(s).trim()).filter(Boolean);
  }
  if (Array.isArray(data.tags)) {
    data.tags = data.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  }
  if (Array.isArray(data.eligibleCountries)) {
    data.eligibleCountries = data.eligibleCountries.map((c) => String(c).trim()).filter(Boolean);
  }

  if (typeof data.category === "string" && !Object.values(OpportunityCategory).includes(data.category as OpportunityCategory)) {
    return NextResponse.json({ error: "Invalid category." }, { status: 400 });
  }

  if (typeof data.imageUrl === "string" && data.imageUrl) {
    if (!looksLikeDirectImageUrl(data.imageUrl)) {
      return NextResponse.json({ error: "That doesn't look like a direct image link — it should end in .jpg, .png, .webp, etc., not a webpage URL." }, { status: 400 });
    }
    try {
      data.imageUrl = await rehostExternalOpportunityImage(data.imageUrl);
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : "Could not fetch that image URL." }, { status: 400 });
    }
  }

  const updated = await prisma.opportunity.update({ where: { id }, data });
  updateOpportunityEmbedding(id).catch(() => {});
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "EDIT_OPPORTUNITY", targetType: "Opportunity", targetId: id, details: updated.title });
  return NextResponse.json(updated);
}

// Admin-only (STAFF+): REQUEST deletion — does not delete anything yet.
// This is step 1 of the three-tier approval chain: STAFF requests ->
// MANAGER recommends -> MASTER approves (see /admin/deletion-requests).
// A STAFF member cannot delete anything unilaterally by design.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const existing = await prisma.opportunity.findUnique({ where: { id }, select: { status: true, title: true } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Web Master (the actual site owner) is the one deliberate exception to
  // "no single admin can unilaterally delete" — everyone else, including
  // Master, still goes through request -> recommend -> approve.
  if (admin.role === "WEB_MASTER") {
    await prisma.opportunity.update({ where: { id }, data: { status: "DELETED", deletedAt: new Date() } });
    logAdminAction({
      adminId: admin.id,
      adminName: admin.name,
      action: "WEB_MASTER_DIRECT_DELETE",
      targetType: "Opportunity",
      targetId: id,
      details: existing.title,
    });
    return NextResponse.json({ deleted: true, immediate: true });
  }

  // Nothing here was ever public (an AI-extracted draft awaiting review, a
  // recruiter's still-pending submission, or something already rejected) —
  // the approval chain below exists to protect already-*live* content from
  // unilateral removal, which doesn't apply. Any STAFF+ admin can remove one
  // of these directly instead of being funneled into a chain meant for a
  // different problem (this used to be the bug: the UI had no delete control
  // at all for these statuses unless you were WEB_MASTER).
  if (NEVER_LIVE_STATUSES.includes(existing.status as (typeof NEVER_LIVE_STATUSES)[number])) {
    await prisma.opportunity.update({ where: { id }, data: { status: "DELETED", deletedAt: new Date() } });
    logAdminAction({
      adminId: admin.id,
      adminName: admin.name,
      action: "DELETE_NEVER_LIVE_OPPORTUNITY",
      targetType: "Opportunity",
      targetId: id,
      details: existing.title,
    });
    return NextResponse.json({ deleted: true, immediate: true });
  }

  try {
    assertValidDeletionTransition(existing.status, "request");
  } catch (err) {
    if (err instanceof InvalidDeletionTransition) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("Unexpected error requesting opportunity deletion:", err);
    logError("api/opportunities/[id] DELETE", err);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }

  const updated = await prisma.opportunity.update({
    where: { id },
    data: buildDeletionUpdate("request", admin.id),
  });
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "REQUEST_DELETE_OPPORTUNITY", targetType: "Opportunity", targetId: id, details: existing.title });
  return NextResponse.json({ requested: true, opportunity: updated });
}
