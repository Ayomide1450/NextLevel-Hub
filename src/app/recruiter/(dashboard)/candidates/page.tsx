import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import Link from "next/link";

// Kept in sync with the recruiter-pipeline stages of the ApplicationStatus
// enum (see ApplicantRow.tsx's STATUSES) — INTERESTED/PREPARING never appear
// here since those are self-tracked-application-only stages an internal
// application never enters.
const STATUS_STYLE: Record<string, string> = {
  APPLIED: "bg-muted text-ink/65",
  UNDER_REVIEW: "bg-muted text-ink/65",
  SHORTLISTED: "bg-gold/10 text-gold-deep",
  ASSESSMENT: "bg-gold/10 text-gold-deep",
  INTERVIEW: "bg-teal/10 text-teal",
  FINAL_INTERVIEW: "bg-teal/10 text-teal",
  OFFER: "bg-teal/15 text-teal",
  ACCEPTED: "bg-teal/15 text-teal",
  REJECTED: "bg-coral/10 text-coral",
};

export default async function RecruiterCandidatesPage() {
  const session = await auth();
  const applications = session?.user?.id
    ? await prisma.application.findMany({
        where: { opportunity: { submittedBy: session.user.id, applicationMethod: "INTERNAL" } },
        include: { user: { select: { name: true, email: true } }, opportunity: { select: { id: true, title: true } } },
        orderBy: { updatedAt: "desc" },
      })
    : [];

  const grouped = new Map<string, { title: string; rows: typeof applications }>();
  for (const app of applications) {
    const key = app.opportunity.id;
    if (!grouped.has(key)) grouped.set(key, { title: app.opportunity.title, rows: [] });
    grouped.get(key)!.rows.push(app);
  }

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Candidates</h2>
      <p className="text-sm text-ink/65 mb-6">Everyone who&apos;s applied to your listings, grouped by job.</p>

      {grouped.size === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">
          No applicants yet across your Internal listings.
        </div>
      )}

      <div className="space-y-6">
        {[...grouped.entries()].map(([opportunityId, group]) => (
          <div key={opportunityId}>
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-sm font-semibold text-ink">{group.title}</h3>
              <Link href={`/recruiter/applicants/${opportunityId}`} className="text-xs font-semibold text-teal">
                Manage this listing →
              </Link>
            </div>
            <div className="bg-white border border-line rounded-2xl overflow-hidden">
              {group.rows.map((app, i) => (
                <div key={app.id} className={`flex items-center justify-between px-5 py-3 ${i !== group.rows.length - 1 ? "border-b border-line" : ""}`}>
                  <div>
                    <div className="text-sm font-medium text-ink">{app.user.name || app.user.email}</div>
                    <div className="text-xs text-ink/40">{app.user.email}</div>
                  </div>
                  <span className={`font-mono text-[10.5px] font-semibold px-2.5 py-1 rounded-full ${STATUS_STYLE[app.status] || "bg-muted text-ink/50"}`}>
                    {app.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
