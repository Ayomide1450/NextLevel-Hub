import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { getApplicantAccess, manageableOpportunityFilter } from "@/lib/recruiter-applicant-access";
import Pagination from "../applicants/[opportunityId]/Pagination";
import { pipelineStatusLabel } from "../applicants/[opportunityId]/pipeline";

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

// Deliberately unbounded further than the per-opportunity applicants page —
// this is a recent-activity feed across every listing a recruiter owns, not
// a full pipeline view, so a larger page size than PAGE_SIZE there is fine.
// Groups can span across a page boundary (a job's applicants split between
// two pages) at high volume, same trade-off any paginated feed makes.
const PAGE_SIZE = 100;

export default async function RecruiterCandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string; prev?: string }>;
}) {
  const sp = await searchParams;
  const session = await auth();
  const currentCursor = sp.cursor ?? "";

  // Workspace-wide, not just this recruiter's own postings. This page is also
  // the only navigation route a teammate has into the applicant pipeline:
  // "My listings" stays owner-only (its actions are Edit/Duplicate, which are
  // posting CRUD, not applicant management), so a colleague reaches an
  // applicants page through "Manage this listing" here.
  const access = session?.user?.id ? await getApplicantAccess(session.user.id) : null;
  const where = access
    ? { opportunity: { ...manageableOpportunityFilter(access), applicationMethod: "INTERNAL" } }
    : { id: "__none__" }; // no session — an impossible filter is simpler than branching the whole query away

  const [totalCount, page] = await Promise.all([
    prisma.application.count({ where }),
    prisma.application.findMany({
      where,
      include: { user: { select: { name: true, email: true } }, opportunity: { select: { id: true, title: true } } },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE + 1,
      ...(currentCursor ? { cursor: { id: currentCursor }, skip: 1 } : {}),
    }),
  ]);

  const hasNext = page.length > PAGE_SIZE;
  const applications = page.slice(0, PAGE_SIZE);
  const nextCursor = hasNext ? applications[applications.length - 1].id : null;

  const grouped = new Map<string, { title: string; rows: typeof applications }>();
  for (const app of applications) {
    const key = app.opportunity.id;
    if (!grouped.has(key)) grouped.set(key, { title: app.opportunity.title, rows: [] });
    grouped.get(key)!.rows.push(app);
  }

  const searchParamsForNav = new URLSearchParams();
  if (sp.prev) searchParamsForNav.set("prev", sp.prev);

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Candidates</h2>
      <p className="text-sm text-ink/65 mb-6">
        {totalCount} applicant{totalCount === 1 ? "" : "s"} across{" "}
        {access?.isTeamWide ? "your team's listings" : "your listings"}, most recently updated first.
      </p>

      {grouped.size === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">
          No applicants yet across {access?.isTeamWide ? "your team's" : "your"} Internal listings.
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
                    {pipelineStatusLabel(app.status)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <Pagination
        basePath="/recruiter/candidates"
        searchParams={searchParamsForNav}
        currentCursor={currentCursor}
        nextCursor={nextCursor}
        hasNext={hasNext}
      />
    </div>
  );
}
