import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { notifyAllAdmins } from "@/lib/admin-notify";
import { looksLikeDirectImageUrl } from "@/lib/validate-image-url";
import { isSafeHttpUrl } from "@/lib/validate-url";
import { rehostExternalOpportunityImage } from "@/lib/supabase";
import { escapeHtml } from "@/lib/html-escape";
import { checkRateLimit } from "@/lib/rate-limit";

// PATCH /api/recruiter/opportunities/[id] — a recruiter editing their OWN
// listing. Only reachable for PENDING/PUBLISHED listings — a REJECTED or
// DELETED one should be duplicated as a fresh submission instead (see
// /recruiter/post-job?duplicate=<id>), not resurrected via edit.
//
// Editing a PUBLISHED listing sends it back to PENDING for re-review —
// deliberate, not an oversight: recruiters can't publish directly in the
// first place (every new submission is reviewed), so letting an edit bypass
// that same review would make the initial gate trivially circumventable
// (post something innocuous, then edit it into something that wouldn't
// have passed review). A typo fix costs a short re-review wait; that's the
// intended tradeoff.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const existing = await prisma.opportunity.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (existing.submittedBy !== userId) {
    return NextResponse.json({ error: "Forbidden — you can only edit your own listings." }, { status: 403 });
  }
  if (existing.status !== "PENDING" && existing.status !== "PUBLISHED") {
    return NextResponse.json({ error: "This listing can no longer be edited — duplicate it as a new submission instead." }, { status: 400 });
  }

  const { allowed, retryAfterMs } = await checkRateLimit(`opportunity-edit:${userId}`, 30, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're editing too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const body = await request.json();
  const { title, organization, description, category, destinationCountry, remote, funding, deadline, applicationMethod, applyUrl, eligibility, eligibleCountries, howToApply, documentsNeeded, benefits, imageUrl, screeningQuestions, salaryMin, salaryMax, salaryCurrency, salaryPeriod, requiredSkills } = body;

  if (!title || !organization || !description || !category) {
    return NextResponse.json({ error: "Missing required fields." }, { status: 400 });
  }
  const method = applicationMethod === "EXTERNAL" ? "EXTERNAL" : "INTERNAL";
  if (method === "EXTERNAL" && !applyUrl) {
    return NextResponse.json({ error: "An application URL is required when applicants apply on your own site." }, { status: 400 });
  }
  if (method === "EXTERNAL" && !isSafeHttpUrl(applyUrl)) {
    return NextResponse.json({ error: "Application URL must be a valid http(s) URL." }, { status: 400 });
  }
  if (imageUrl && !looksLikeDirectImageUrl(imageUrl)) {
    return NextResponse.json({ error: "That doesn't look like a direct image link — it should end in .jpg, .png, .webp, etc., not a webpage URL." }, { status: 400 });
  }

  const parsedSalaryMin = salaryMin === "" || salaryMin == null ? null : Number(salaryMin);
  const parsedSalaryMax = salaryMax === "" || salaryMax == null ? null : Number(salaryMax);
  if ((parsedSalaryMin != null && !Number.isFinite(parsedSalaryMin)) || (parsedSalaryMax != null && !Number.isFinite(parsedSalaryMax))) {
    return NextResponse.json({ error: "Salary min/max must be numbers." }, { status: 400 });
  }
  if (parsedSalaryMin != null && parsedSalaryMax != null && parsedSalaryMin > parsedSalaryMax) {
    return NextResponse.json({ error: "Minimum salary can't be greater than maximum." }, { status: 400 });
  }

  // Only re-hosts a NEW image URL — if the recruiter left the existing
  // (already-hosted) imageUrl untouched, re-fetching/re-hosting it again on
  // every edit would be wasteful and could fail if the original external
  // source has since gone offline, breaking an otherwise-unrelated edit.
  let hostedImageUrl: string | null = existing.imageUrl;
  if (imageUrl && imageUrl !== existing.imageUrl) {
    try {
      hostedImageUrl = await rehostExternalOpportunityImage(imageUrl);
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : "Could not fetch that image URL." }, { status: 400 });
    }
  } else if (!imageUrl) {
    hostedImageUrl = null;
  }

  const wasPublished = existing.status === "PUBLISHED";

  const updated = await prisma.opportunity.update({
    where: { id },
    data: {
      title,
      organization,
      description,
      category,
      destinationCountry: destinationCountry || null,
      remote: Boolean(remote),
      funding: funding || null,
      deadline: deadline ? new Date(deadline) : null,
      applicationMethod: method,
      applyUrl: method === "EXTERNAL" ? applyUrl : null,
      eligibility: eligibility || null,
      eligibleCountries: Array.isArray(eligibleCountries) ? eligibleCountries.map((c: string) => String(c).trim()).filter(Boolean) : [],
      howToApply: howToApply || null,
      documentsNeeded: documentsNeeded || null,
      benefits: benefits || null,
      imageUrl: hostedImageUrl,
      salaryMin: parsedSalaryMin,
      salaryMax: parsedSalaryMax,
      salaryCurrency: salaryCurrency || null,
      salaryPeriod: salaryPeriod || null,
      requiredSkills: Array.isArray(requiredSkills) ? requiredSkills.map((s: string) => String(s).trim()).filter(Boolean) : [],
      ...(wasPublished ? { status: "PENDING" as const } : {}),
    },
  });

  if (Array.isArray(screeningQuestions)) {
    await prisma.screeningQuestion.deleteMany({ where: { opportunityId: id } });
    if (screeningQuestions.length > 0) {
      await prisma.screeningQuestion.createMany({
        data: screeningQuestions.map((question: string, order: number) => ({ opportunityId: id, question, order })),
      });
    }
  }

  if (wasPublished) {
    notifyAllAdmins(
      "Recruiter edited a published listing — needs re-review",
      `<p>A published listing was edited and needs re-review before it goes live again:</p>
       <p><strong>${escapeHtml(title)}</strong> at ${escapeHtml(organization)}</p>
       <p>Review it at /admin/submissions.</p>`
    ).catch(() => {});
  }

  return NextResponse.json({ opportunity: updated });
}
