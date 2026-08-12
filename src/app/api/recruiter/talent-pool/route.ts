import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";

// GET /api/recruiter/talent-pool — this recruiter's saved candidates
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const entries = await prisma.talentPoolEntry.findMany({
    where: { recruiterId: userId },
    orderBy: { createdAt: "desc" },
    include: {
      candidate: {
        select: {
          id: true,
          name: true,
          email: true,
          profile: { select: { skills: true, education: true, country: true, careerInterests: true, discoverableByRecruiters: true } },
        },
      },
    },
  });

  return NextResponse.json({ entries });
}

// POST /api/recruiter/talent-pool — { candidateUserId, note? }
// Upserts — saving an already-saved candidate again just updates the note
// rather than erroring, since re-saving with a fresh note is a real,
// expected action ("update why I'm keeping this person in mind").
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed, retryAfterMs } = await checkRateLimit(`talent-pool-add:${userId}`, 30, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're saving candidates too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const { candidateUserId, note } = await request.json().catch(() => ({}));
  if (!candidateUserId) return NextResponse.json({ error: "candidateUserId is required" }, { status: 400 });

  const candidate = await prisma.user.findUnique({ where: { id: candidateUserId } });
  if (!candidate) return NextResponse.json({ error: "Candidate not found" }, { status: 404 });

  const entry = await prisma.talentPoolEntry.upsert({
    where: { recruiterId_candidateUserId: { recruiterId: userId, candidateUserId } },
    update: { note: note || null },
    create: { recruiterId: userId, candidateUserId, note: note || null },
  });

  return NextResponse.json({ entry }, { status: 201 });
}
