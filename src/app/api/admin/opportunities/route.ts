import { NextResponse } from "next/server";
import { OpportunityCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { updateOpportunityEmbedding } from "@/lib/vector-search";
import { notifyInstantSubscribers } from "@/lib/notification-engine";
import { invalidateCache, CACHE_KEYS } from "@/lib/cache";
import { looksLikeDirectImageUrl } from "@/lib/validate-image-url";
import { rehostExternalOpportunityImage } from "@/lib/supabase";
import { logAdminAction } from "@/lib/admin-audit";

// POST /api/admin/opportunities — create a new opportunity (STAFF+)
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const { title, organization, description, category, destinationCountry, remote, funding, deadline, applicationMethod, applyUrl, eligibility, eligibleCountries, howToApply, documentsNeeded, benefits, imageUrl, salaryMin, salaryMax, salaryCurrency, salaryPeriod, requiredSkills } = body;

  if (!title || !organization || !description || !category) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }
  if (!Object.values(OpportunityCategory).includes(category)) {
    return NextResponse.json({ error: "Invalid category." }, { status: 400 });
  }
  const method = applicationMethod === "INTERNAL" ? "INTERNAL" : "EXTERNAL";
  if (method === "EXTERNAL" && !applyUrl) {
    return NextResponse.json({ error: "An official application link is required for External opportunities." }, { status: 400 });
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
      remote: !!remote,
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
      postedByAdminId: admin.id,
      postedByAdminName: admin.name,
    },
  });

  updateOpportunityEmbedding(opportunity.id).catch(() => {});
  notifyInstantSubscribers(opportunity).catch((err) => console.error("Instant subscriber notification failed:", err));
  invalidateCache(CACHE_KEYS.FEATURED_OPPORTUNITIES, CACHE_KEYS.TRENDING_OPPORTUNITIES).catch(() => {});
  logAdminAction({ adminId: admin.id, adminName: admin.name, action: "CREATE_OPPORTUNITY", targetType: "Opportunity", targetId: opportunity.id, details: title });
  return NextResponse.json(opportunity, { status: 201 });
}
