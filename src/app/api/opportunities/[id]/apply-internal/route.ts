import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { notifyNewApplication } from "@/lib/application-notify";
import { computeApplicationMatchScore } from "@/lib/match-score";
import { recordApplicationEvent } from "@/lib/application-events";

// POST /api/opportunities/[id]/apply-internal — { note? }
// The real INTERNAL application submission — creates or updates the
// Application row directly to APPLIED, no external redirect involved at
// all. This is what makes an INTERNAL opportunity's apply flow genuinely
// different from an EXTERNAL one, not just a relabeled button.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const opportunity = await prisma.opportunity.findUnique({ where: { id } });
  if (!opportunity) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (opportunity.status !== "PUBLISHED") {
    return NextResponse.json({ error: "This opportunity isn't currently accepting applications." }, { status: 400 });
  }
  if (opportunity.applicationMethod !== "INTERNAL") {
    return NextResponse.json({ error: "This opportunity isn't set up for on-platform applications." }, { status: 400 });
  }

  const { note, answers } = await request.json();

  const existing = await prisma.application.findFirst({ where: { userId, opportunityId: id } });
  const application = existing
    ? await prisma.application.update({ where: { id: existing.id }, data: { status: "APPLIED", notes: note || undefined } })
    : await prisma.application.create({ data: { userId, opportunityId: id, status: "APPLIED", notes: note || undefined } });

  // Only a genuinely new application, not a re-apply/edit — avoids notifying
  // the recruiter again every time someone updates their note or reapplies.
  if (!existing && opportunity.submittedBy) {
    const candidate = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
    notifyNewApplication(opportunity.submittedBy, candidate?.name || candidate?.email || "A candidate", opportunity.title);
    recordApplicationEvent({ applicationId: application.id, type: "CREATED", actorType: "CANDIDATE", message: "Applied" });
  }

  // Closes the loop on a recruiter-sent invite, if this application came
  // from one — silently a no-op (updateMany matches 0 rows) otherwise.
  prisma.candidateInvite.updateMany({
    where: { opportunityId: id, candidateUserId: userId, status: "PENDING" },
    data: { status: "APPLIED", respondedAt: new Date() },
  }).catch(() => {});

  if (Array.isArray(answers) && answers.length > 0) {
    // Clear any previous answers first (covers the re-apply/update case) then insert fresh.
    await prisma.screeningAnswer.deleteMany({ where: { applicationId: application.id } });
    await prisma.screeningAnswer.createMany({
      data: answers
        .filter((a: { questionId: string; answer: string }) => a.answer?.trim())
        .map((a: { questionId: string; answer: string }) => ({ applicationId: application.id, questionId: a.questionId, answer: a.answer })),
    });
  }

  // Fire-and-forget — only meaningful for recruiter-owned postings, which is
  // what INTERNAL effectively always means in practice. Recomputed on a
  // re-apply too, since the candidate's skills/resume may have changed
  // since the original submission.
  if (opportunity.submittedBy) {
    computeApplicationMatchScore(application.id).catch(() => {});
  }

  return NextResponse.json({ application });
}
