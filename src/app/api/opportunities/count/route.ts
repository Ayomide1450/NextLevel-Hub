import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// GET /api/opportunities/count?categories=SCHOLARSHIP,REMOTE_JOB&country=Nigeria
// Public, read-only — powers the "we found X opportunities matching you"
// teaser in the signup wizard. Deliberately a real query against the actual
// data, not a hardcoded/decorative number — the whole point is that it's true.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const categories = searchParams.get("categories")?.split(",").filter(Boolean) ?? [];
  const country = searchParams.get("country");

  const count = await prisma.opportunity.count({
    where: {
      status: "PUBLISHED",
      AND: [
        { OR: [{ deadline: null }, { deadline: { gte: new Date() } }] },
        ...(categories.length > 0 ? [{ category: { in: categories as never[] } }] : []),
        ...(country && country !== "Other" ? [{ OR: [{ destinationCountry: country }, { remote: true }] }] : []),
      ],
    },
  });

  return NextResponse.json({ count });
}
