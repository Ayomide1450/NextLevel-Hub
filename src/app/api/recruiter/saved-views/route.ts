import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_VIEWS_PER_RECRUITER = 20; // a sanity ceiling, not a real product limit — nothing here needs more than a handful

// GET /api/recruiter/saved-views — this recruiter's own saved applicant filter combos
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const views = await prisma.recruiterSavedView.findMany({
    where: { recruiterId: userId },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ views });
}

// POST /api/recruiter/saved-views — { name, filters: { status?, gender?, sort?, view? } }
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed, retryAfterMs } = await checkRateLimit(`saved-view-create:${userId}`, 20, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're saving views too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const { name, filters } = await request.json().catch(() => ({}));
  const trimmedName = typeof name === "string" ? name.trim() : "";
  if (!trimmedName) return NextResponse.json({ error: "Name is required." }, { status: 400 });
  if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
    return NextResponse.json({ error: "filters must be an object." }, { status: 400 });
  }

  const count = await prisma.recruiterSavedView.count({ where: { recruiterId: userId } });
  if (count >= MAX_VIEWS_PER_RECRUITER) {
    return NextResponse.json({ error: `You can save up to ${MAX_VIEWS_PER_RECRUITER} views — delete one first.` }, { status: 400 });
  }

  const view = await prisma.recruiterSavedView.create({
    data: { recruiterId: userId, name: trimmedName, filters },
  });
  return NextResponse.json({ view }, { status: 201 });
}
