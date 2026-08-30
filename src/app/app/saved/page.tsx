import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import OpportunityCard from "@/components/ui/OpportunityCard";
import { formatSalaryRange } from "@/lib/salary";

function formatDate(d: Date | null) {
  if (!d) return "No deadline";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

const categoryLabels: Record<string, string> = {
  SCHOLARSHIP: "Scholarships", REMOTE_JOB: "Remote Jobs", INTERNSHIP: "Internships",
  GRANT: "Grants", FELLOWSHIP: "Fellowships", COMPETITION: "Competitions", CONFERENCE: "Conferences",
  FREE_TRAINING: "Free Online Training", PAID_TRAINING: "Paid Online Training",
  UNITED_NATIONS: "United Nations", LEADERSHIP_PROGRAM: "Leadership Programs",
};

export default async function SavedOpportunitiesPage() {
  const session = await auth();
  if (!session?.user?.id) return null; // middleware already redirects, this is a type-safety fallback

  const saved = await prisma.savedOpportunity.findMany({
    where: { userId: session.user.id },
    include: { opportunity: true },
    orderBy: { id: "desc" },
  });

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Saved opportunities</h2>
      <p className="text-ink/65 text-sm mb-6">{saved.length} saved</p>

      {saved.length === 0 ? (
        <div className="bg-muted rounded-2xl p-10 text-center text-ink/50 text-sm">
          Nothing saved yet — <Link href="/app/opportunities" className="text-ink font-semibold underline">browse opportunities</Link> to get started.
        </div>
      ) : (
        saved.map((s) => {
          const salaryDisplay = formatSalaryRange(s.opportunity) || s.opportunity.funding;
          return (
          <OpportunityCard
            key={s.id}
            id={s.opportunity.id}
            title={s.opportunity.title}
            org={s.opportunity.organization}
            tags={[
              ...(salaryDisplay ? [{ label: salaryDisplay, tone: "gold" as const }] : []),
              { label: categoryLabels[s.opportunity.category] ?? s.opportunity.category, tone: "teal" as const },
            ]}
            closes={formatDate(s.opportunity.deadline)}
            route={s.opportunity.remote ? "ANY → RMT" : s.opportunity.destinationCountry?.slice(0, 3).toUpperCase() || "—"}
            savedDefault={true}
          />
          );
        })
      )}
    </div>
  );
}
