import { prisma } from "@/lib/prisma";
import SubmissionRow from "./SubmissionRow";

export default async function AdminSubmissionsPage() {
  const submissions = await prisma.opportunity.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
  });

  const submitterIds = Array.from(new Set(submissions.map((s) => s.submittedBy).filter((x): x is string => !!x)));
  const submitters = await prisma.user.findMany({
    where: { id: { in: submitterIds } },
    select: { id: true, name: true, email: true },
  });
  const submitterByIdMap = Object.fromEntries(submitters.map((u) => [u.id, u]));

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Submissions</h2>
      <p className="text-sm text-ink/65 mb-6">Recruiter-submitted opportunities awaiting review before they go live.</p>

      {submissions.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">Nothing pending review.</div>
      )}

      <div className="space-y-3">
        {submissions.map((s) => (
          <SubmissionRow
            key={s.id}
            id={s.id}
            title={s.title}
            organization={s.organization}
            category={s.category}
            deadline={s.deadline ? s.deadline.toISOString() : null}
            submitter={s.submittedBy ? submitterByIdMap[s.submittedBy] ?? null : null}
            description={s.description}
            applicationMethod={s.applicationMethod}
            applyUrl={s.applyUrl}
            eligibility={s.eligibility}
            howToApply={s.howToApply}
            documentsNeeded={s.documentsNeeded}
            benefits={s.benefits}
            imageUrl={s.imageUrl}
            country={s.country}
            remote={s.remote}
            funding={s.funding}
          />
        ))}
      </div>
    </div>
  );
}
