import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getApplicantAccess, canManageApplicantsOf } from "@/lib/recruiter-applicant-access";
import { notifyDocumentRequested } from "@/lib/application-notify";
import { checkRateLimit } from "@/lib/rate-limit";

// POST /api/recruiter/applications/[id]/document-request — { label }
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({
    where: { id },
    include: { opportunity: { select: { title: true, organization: true, submittedBy: true } } },
  });
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const access = await getApplicantAccess(userId);
  if (!canManageApplicantsOf(application.opportunity.submittedBy, access)) {
    return NextResponse.json({ error: "Forbidden — you can only manage applicants for postings in your workspace." }, { status: 403 });
  }

  const { allowed, retryAfterMs } = await checkRateLimit(`doc-request:${userId}`, 20, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're sending requests too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const { label } = await request.json().catch(() => ({}));
  const trimmedLabel = typeof label === "string" ? label.trim() : "";
  if (!trimmedLabel) return NextResponse.json({ error: "A document label is required." }, { status: 400 });

  const documentRequest = await prisma.documentRequest.create({
    data: { applicationId: id, label: trimmedLabel, requestedByRecruiterId: userId },
  });

  notifyDocumentRequested(application.userId, application.opportunity.title, application.opportunity.organization, trimmedLabel, id).catch(() => {});

  return NextResponse.json({ documentRequest }, { status: 201 });
}
