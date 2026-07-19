import { redirect, notFound } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import ApplicantRow from "./ApplicantRow";

// Real pipeline order, matching the Post -> Apply -> Screening -> Interview
// -> Offer flow. REJECTED gets its own column at the end rather than being
// mixed in, since it's a terminal state a recruiter reviews separately, not
// something they're actively moving candidates through day to day.
const PIPELINE_COLUMNS = [
  { key: "APPLIED", label: "Applied", statuses: ["INTERESTED", "PREPARING", "APPLIED"] },
  { key: "SCREENING", label: "Screening", statuses: ["ASSESSMENT"] },
  { key: "INTERVIEW", label: "Interview", statuses: ["INTERVIEW"] },
  { key: "OFFER", label: "Offer", statuses: ["OFFER", "ACCEPTED"] },
  { key: "REJECTED", label: "Rejected", statuses: ["REJECTED"] },
];

export default async function RecruiterApplicantsPage({ params }: { params: Promise<{ opportunityId: string }> }) {
  const { opportunityId } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const opportunity = await prisma.opportunity.findUnique({ where: { id: opportunityId } });
  if (!opportunity || opportunity.submittedBy !== session.user.id) notFound();
  if (opportunity.applicationMethod !== "INTERNAL") redirect("/recruiter/listings");

  const applications = await prisma.application.findMany({
    where: { opportunityId },
    include: { user: { select: { name: true, email: true } } },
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

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">{opportunity.title}</h2>
      <p className="text-sm text-ink/60 mb-6">{applications.length} applicant{applications.length === 1 ? "" : "s"} across the pipeline</p>

      {applications.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">No applicants yet.</div>
      )}

      {applications.length > 0 && (
        <div className="flex gap-4 overflow-x-auto pb-4 -mx-1 px-1">
          {PIPELINE_COLUMNS.map((col) => {
            const colApplications = applications.filter((a) => col.statuses.includes(a.status));
            return (
              <div key={col.key} className="flex-shrink-0 w-[320px]">
                <div className="flex items-center justify-between mb-3 px-1">
                  <h3 className="font-mono text-[11px] uppercase tracking-[0.1em] text-ink/50">{col.label}</h3>
                  <span className="font-mono text-[11px] font-semibold bg-muted text-ink/60 w-5 h-5 rounded-full flex items-center justify-center">
                    {colApplications.length}
                  </span>
                </div>
                <div className="space-y-3 min-h-[80px]">
                  {colApplications.length === 0 && (
                    <div className="border-2 border-dashed border-line rounded-2xl h-20 flex items-center justify-center text-xs text-ink/30">
                      No one here yet
                    </div>
                  )}
                  {colApplications.map((a) => (
                    <ApplicantRow
                      key={a.id}
                      id={a.id}
                      name={a.user.name || a.user.email}
                      email={a.user.email}
                      status={a.status}
                      recruiterNotes={a.recruiterNotes}
                      interviewRound={a.interviewRound}
                      interviewScheduledAt={a.interviewScheduledAt?.toISOString() ?? null}
                      interviewScore={a.interviewScore}
                      screeningAnswers={answersByApplication.get(a.id) || []}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
