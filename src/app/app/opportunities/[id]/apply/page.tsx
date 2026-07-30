import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import ApplyForm from "./ApplyForm";

// The actual INTERNAL application flow — this is the whole point of the
// applicationMethod distinction: no external redirect happens here at all,
// the application is genuinely submitted and stored on this platform.
export default async function InternalApplyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect(`/login?callbackUrl=/app/opportunities/${id}/apply`);

  const opportunity = await prisma.opportunity.findUnique({ where: { id } });
  if (!opportunity || opportunity.status !== "PUBLISHED") notFound();
  if (opportunity.applicationMethod !== "INTERNAL") redirect(`/app/opportunities/${id}`);

  const profile = await prisma.profile.findUnique({ where: { userId: session.user.id } });
  const existing = await prisma.application.findFirst({ where: { userId: session.user.id, opportunityId: id } });
  const questions = await prisma.screeningQuestion.findMany({ where: { opportunityId: id }, orderBy: { order: "asc" } });

  const isActiveApplication = Boolean(existing && !["INTERESTED", "PREPARING", "REJECTED"].includes(existing.status));

  return (
    <div className="max-w-xl mx-auto">
      <Link href={`/app/opportunities/${id}`} className="font-mono text-[13px] text-ink/65 font-semibold mb-4 inline-block">← Back to listing</Link>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Apply — {opportunity.title}</h2>
      <p className="text-sm text-ink/65 mb-6">{opportunity.organization}</p>

      <ApplyForm
        opportunityId={id}
        hasResume={Boolean(profile?.resumeUrl)}
        alreadyApplied={isActiveApplication}
        wasRejected={existing?.status === "REJECTED"}
        recruiterResponse={existing?.status === "REJECTED" ? existing.candidateMessage : null}
        questions={questions.map((q) => ({ id: q.id, question: q.question, required: q.required }))}
      />
    </div>
  );
}
