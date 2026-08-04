import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import ApplicationCard from "@/components/ui/ApplicationCard";
import { Stagger, StaggerItem } from "@/components/ui/Stagger";
import MotionTap from "@/components/ui/MotionTap";

// Must cover every ApplicationStatus value (prisma/schema.prisma) — missing
// a status here doesn't error, it just makes applications in that status
// silently vanish from the board while the "N tracked" count above still
// includes them, which is exactly what happened before ASSESSMENT/REJECTED/
// ACCEPTED were added (recruiters actively set all three via the applicant
// status-update route).
const columns = [
  { key: "INTERESTED", title: "Interested" },
  { key: "PREPARING", title: "Preparing" },
  { key: "APPLIED", title: "Applied" },
  { key: "UNDER_REVIEW", title: "Under Review" },
  { key: "SHORTLISTED", title: "Shortlisted" },
  { key: "SCREENING", title: "Screening" },
  { key: "ASSESSMENT", title: "Assessment" },
  { key: "INTERVIEW", title: "Interview" },
  { key: "FINAL_INTERVIEW", title: "Final Interview" },
  { key: "REFERENCE_CHECK", title: "Reference Check" },
  { key: "OFFER", title: "Offer" },
  { key: "REJECTED", title: "Rejected" },
  { key: "ACCEPTED", title: "Accepted" },
];

export default async function ApplicationTrackerPage() {
  const session = await auth();
  if (!session?.user?.id) return null;

  const applications = await prisma.application.findMany({
    where: { userId: session.user.id },
    include: { opportunity: true },
    orderBy: { updatedAt: "desc" },
  });

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="font-display text-2xl text-ink font-semibold mb-1">Application tracker</h2>
          <p className="text-ink/65 text-sm">{applications.length} tracked application{applications.length !== 1 ? "s" : ""}</p>
        </div>
        <MotionTap>
          <Link href="/app/opportunities" className="bg-ink text-white text-sm font-semibold px-5 py-2.5 rounded-xl block">Browse opportunities</Link>
        </MotionTap>
      </div>

      {applications.length === 0 ? (
        <div className="bg-muted rounded-2xl p-10 text-center text-ink/50 text-sm">
          Nothing tracked yet — open any opportunity and hit &quot;Apply now&quot; to start tracking it here.
        </div>
      ) : (
        <Stagger className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-4">
          {columns.map((col) => {
            const items = applications.filter((a) => a.status === col.key);
            return (
              <StaggerItem key={col.key} className="bg-muted rounded-2xl p-3.5 min-h-[220px]">
                <div className="font-mono text-[11px] uppercase tracking-wide text-ink/50 mb-3 px-1">
                  {col.title} <span className="text-ink/30">· {items.length}</span>
                </div>
                {items.map((a) => (
                  <ApplicationCard key={a.id} id={a.id} name={a.opportunity.title} org={a.opportunity.organization} status={a.status} applicationMethod={a.opportunity.applicationMethod} />
                ))}
              </StaggerItem>
            );
          })}
        </Stagger>
      )}
    </div>
  );
}
