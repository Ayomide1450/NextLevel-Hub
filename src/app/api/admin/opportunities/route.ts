import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

// POST /api/admin/opportunities — create a new opportunity (STAFF+)
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const { title, organization, description, category, country, remote, funding, deadline, applyUrl, eligibility, howToApply, documentsNeeded, benefits, imageUrl } = body;

  if (!title || !organization || !description || !category || !applyUrl) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }

  const opportunity = await prisma.opportunity.create({
    data: {
      title,
      organization,
      description,
      category,
      country: country || null,
      remote: !!remote,
      funding: funding || null,
      deadline: deadline ? new Date(deadline) : null,
      applyUrl,
      eligibility: eligibility || null,
      howToApply: howToApply || null,
      documentsNeeded: documentsNeeded || null,
      benefits: benefits || null,
      imageUrl: imageUrl || null,
    },
  });

  return NextResponse.json(opportunity, { status: 201 });
}
