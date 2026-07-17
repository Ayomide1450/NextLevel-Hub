import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";

const VALID_STATUSES = ["INTERESTED", "PREPARING", "APPLIED", "ASSESSMENT", "INTERVIEW", "OFFER", "REJECTED", "ACCEPTED"];

// POST /api/recruiter/applications/[id]/update — { status?, recruiterNotes?, interviewScore? }
// Only the recruiter who actually posted the opportunity this application is
// for can manage it — checked via opportunity.submittedBy, not just "any recruiter."
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({ where: { id }, include: { opportunity: true } });
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (application.opportunity.submittedBy !== session.user.id) {
    return NextResponse.json({ error: "Forbidden — you can only manage applicants for your own postings." }, { status: 403 });
  }

  const { status, recruiterNotes, interviewScore } = await request.json();
  const data: Record<string, unknown> = {};
  if (status !== undefined) {
    if (!VALID_STATUSES.includes(status)) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    data.status = status;
  }
  if (recruiterNotes !== undefined) data.recruiterNotes = recruiterNotes;
  if (interviewScore !== undefined) {
    const n = Number(interviewScore);
    if (Number.isNaN(n) || n < 1 || n > 10) return NextResponse.json({ error: "Score must be 1-10." }, { status: 400 });
    data.interviewScore = n;
  }

  const updated = await prisma.application.update({ where: { id }, data });
  return NextResponse.json(updated);
}
