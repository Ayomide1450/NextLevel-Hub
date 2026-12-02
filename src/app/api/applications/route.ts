import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// GET /api/applications — current user's applications
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const applications = await prisma.application.findMany({
    where: { userId },
    include: { opportunity: true },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json(applications);
}

// POST /api/applications — { opportunityId } — start tracking an opportunity
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { opportunityId } = await request.json();
  if (!opportunityId) return NextResponse.json({ error: "opportunityId is required" }, { status: 400 });

  // This endpoint creates a SELF-TRACKED row (status INTERESTED) for the
  // external-apply flow — "I clicked through to the company's site". It must
  // never run against an INTERNAL listing, which has a real on-platform
  // application flow of its own.
  //
  // Enforced here rather than trusted from the client, which is the lesson
  // from the deleted-candidate reminder bug: the UI already only calls this
  // for EXTERNAL listings, so the invariant held by convention. But the
  // recruiter's applicants page folds INTERESTED/PREPARING into its "Applied"
  // column, so a row created here against an internal posting would appear
  // as a genuine applicant the recruiter could move through the pipeline and
  // email — for somebody who never applied.
  const opportunity = await prisma.opportunity.findUnique({
    where: { id: opportunityId },
    select: { applicationMethod: true },
  });
  if (!opportunity) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (opportunity.applicationMethod === "INTERNAL") {
    return NextResponse.json(
      { error: "This opportunity is applied to on-platform — use the apply flow instead of tracking it." },
      { status: 400 }
    );
  }

  // Idempotent by design: the external-apply flow needs the application's id
  // on EVERY departure from the site (to arm the "Did you apply?" prompt),
  // including when the row already exists from a previous click. The old
  // behavior — create() hitting the unique constraint and throwing — left
  // repeat clicks with no id at all. Pre-check for the common case, catch
  // the P2002 race for the rare one; either way the caller gets the row.
  const existing = await prisma.application.findUnique({
    where: { userId_opportunityId: { userId, opportunityId } },
    select: { id: true },
  });
  if (existing) return NextResponse.json({ id: existing.id, alreadyTracked: true });

  try {
    const application = await prisma.application.create({
      data: { userId, opportunityId, status: "INTERESTED" },
      select: { id: true },
    });
    return NextResponse.json(application, { status: 201 });
  } catch {
    const raced = await prisma.application.findUnique({
      where: { userId_opportunityId: { userId, opportunityId } },
      select: { id: true },
    });
    if (raced) return NextResponse.json({ id: raced.id, alreadyTracked: true });
    throw new Error("Failed to create application");
  }
}
