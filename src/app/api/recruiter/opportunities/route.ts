import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { notifyAllAdmins } from "@/lib/admin-notify";
import { looksLikeDirectImageUrl } from "@/lib/validate-image-url";
import { isSafeHttpUrl } from "@/lib/validate-url";
import { rehostExternalOpportunityImage } from "@/lib/supabase";
import { escapeHtml } from "@/lib/html-escape";
import { checkRateLimit } from "@/lib/rate-limit";

// GET /api/recruiter/opportunities — the signed-in recruiter's own submissions
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const opportunities = await prisma.opportunity.findMany({
    where: { submittedBy: userId },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ opportunities });
}

// POST /api/recruiter/opportunities — submit a new listing for review.
// Always lands as PENDING — recruiters can't publish directly, same
// Submissions queue Staff already reviews for any other source.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, name: true } });
  if (!user || user.role !== "RECRUITER") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { allowed, retryAfterMs } = await checkRateLimit(`opportunity-create:${userId}`, 20, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're submitting too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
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
  // Rendered as raw <a href> on the admin Submissions review page — a
  // javascript: value would run in the reviewing admin's browser on click.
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

  let hostedImageUrl: string | null = null;
  if (imageUrl) {
    try {
      hostedImageUrl = await rehostExternalOpportunityImage(imageUrl);
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : "Could not fetch that image URL." }, { status: 400 });
    }
  }

  const opportunity = await prisma.opportunity.create({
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
      status: "PENDING",
      submittedBy: userId,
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
    },
  });

  if (Array.isArray(screeningQuestions) && screeningQuestions.length > 0) {
    await prisma.screeningQuestion.createMany({
      data: screeningQuestions.map((question: string, order: number) => ({ opportunityId: opportunity.id, question, order })),
    });
  }

  notifyAllAdmins(
    "New recruiter submission awaiting review",
    `<p><strong>${escapeHtml(user.name || "A recruiter")}</strong> submitted a new opportunity for review:</p>
     <p><strong>${escapeHtml(title)}</strong> at ${escapeHtml(organization)}</p>
     <p>Review it at /admin/submissions.</p>`
  ).catch(() => {}); // best-effort — the submission itself already saved successfully

  return NextResponse.json({ opportunity }, { status: 201 });
}
