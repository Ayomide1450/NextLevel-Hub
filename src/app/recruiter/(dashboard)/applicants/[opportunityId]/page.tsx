import { redirect, notFound } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { computeSkillMatch } from "@/lib/skill-match";
import KanbanBoard from "./KanbanBoard";

export default async function RecruiterApplicantsPage({ params }: { params: Promise<{ opportunityId: string }> }) {
  const { opportunityId } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const opportunity = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
  if (!opportunity || opportunity.submittedBy !== session.user.id) notFound();
  if (opportunity.applicationMethod !== "INTERNAL") redirect("/recruiter/listings");

  const applications = await prisma.application.findMany({
    where: { opportunityId },
    include: { user: { select: { name: true, email: true, profile: { select: { skills: true, gender: true } } } } },
    orderBy: { updatedAt: "desc" },
  });

  const questions = await prisma.screeningQuestion.findMany({ where: { opportunityId }, orderBy: { order: "asc" } });
  const questionMap = new Map(questions.map((q) => [q.id, q.question]));
  const allAnswers = await prisma.screeningAnswer.findMany({
    where: { applicationId: { in: applications.map((a) => a.id) } },
  });
  const answersByApplication = new Map<string, { question: string; answer: string }[]>();
  for (const ans of allAnswers) {
    const list = answersByApplication.get(ans.applicationId) || [];
    list.push({ question: questionMap.get(ans.questionId) || "Question", answer: ans.answer });
    answersByApplication.set(ans.applicationId, list);
  }

  // Matched against the opportunity's own text — title carries more
  // relevance than the long description, so it's included plainly too.
  const opportunityText = [opportunity.title, opportunity.description, opportunity.eligibility].filter(Boolean).join(" ");

  const serialized = applications.map((a) => {
    const skillMatch = computeSkillMatch(a.user.profile?.skills || [], opportunityText);
    return {
      id: a.id,
      name: a.user.name || a.user.email,
      email: a.user.email,
      gender: a.user.profile?.gender ?? null,
      status: a.status,
      recruiterNotes: a.recruiterNotes,
      interviewRound: a.interviewRound,
      interviewScheduledAt: a.interviewScheduledAt?.toISOString() ?? null,
      interviewScore: a.interviewScore,
      screeningAnswers: answersByApplication.get(a.id) || [],
      skillMatch,
    };
  });

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">{opportunity.title}</h2>
      <p className="text-sm text-ink/65 mb-6">
        {applications.length} applicant{applications.length === 1 ? "" : "s"} across the pipeline
        <span className="hidden sm:inline"> — drag a card between columns, or use the status dropdown</span>
      </p>

      {applications.length === 0 ? (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">No applicants yet.</div>
      ) : (
        <KanbanBoard applications={serialized} />
      )}
    </div>
  );
}
