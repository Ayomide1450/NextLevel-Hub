import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { Prisma, ApplicationStatus, OpportunityCategory } from "@prisma/client";
import MotionTap from "@/components/ui/MotionTap";
import { categoryLabels } from "@/lib/opportunity-category-labels";
import { APPLICATION_GROUPS, STATUS_GROUP_FOR } from "./pipeline";
import ApplicationFilters from "./ApplicationFilters";
import ApplicationBoard from "./ApplicationBoard";
import ApplicationListView from "./ApplicationListView";
import Pagination from "./Pagination";

// Bounds every query and every render to a fixed, small slice — the same
// fix already proven out on the recruiter side's applicants page (see
// src/app/recruiter/(dashboard)/applicants/[opportunityId]/page.tsx, whose
// own comment calls out the exact class of bug this page had: "no take/
// skip/cursor at all, loaded everything unbounded"). Smaller than the
// recruiter's PAGE_SIZE=50 since each row here carries more per-item info
// (title, org, category, method, deadline, updated) and Board view further
// caps what's rendered per column on top of this.
const PAGE_SIZE = 20;

export default async function ApplicationTrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string; prev?: string; status?: string; category?: string; method?: string; sort?: string; q?: string; view?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) return null;
  const userId = session.user.id;
  const sp = await searchParams;

  const statusGroup = sp.status ? APPLICATION_GROUPS.find((g) => g.key === sp.status) : undefined;
  const category = sp.category && sp.category in categoryLabels ? sp.category : undefined;
  const method = sp.method === "INTERNAL" || sp.method === "EXTERNAL" ? sp.method : undefined;
  const q = sp.q?.trim();

  // category/method/q all filter on the related `opportunity` — combined
  // into a single Prisma.OpportunityWhereInput rather than three separate
  // `opportunity:` spreads, which would silently overwrite each other (a
  // later object-spread key wins) and drop whichever filter was written
  // first. Kept separate from the status-group filter (baseWhere vs where
  // below) so the groupBy count query can share every filter except status.
  const opportunityWhere: Prisma.OpportunityWhereInput = {
    ...(category ? { category: category as OpportunityCategory } : {}),
    ...(method ? { applicationMethod: method } : {}),
    ...(q
      ? {
          OR: [
            { title: { contains: q, mode: "insensitive" as const } },
            { organization: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const baseWhere: Prisma.ApplicationWhereInput = {
    userId,
    ...(Object.keys(opportunityWhere).length > 0 ? { opportunity: opportunityWhere } : {}),
  };

  const where: Prisma.ApplicationWhereInput = {
    ...baseWhere,
    ...(statusGroup ? { status: { in: statusGroup.statuses as unknown as ApplicationStatus[] } } : {}),
  };

  const currentCursor = sp.cursor ?? "";
  const sort = sp.sort === "deadline" ? "deadline" : "recent";
  const orderBy: Prisma.ApplicationOrderByWithRelationInput[] =
    sort === "deadline"
      ? [{ opportunity: { deadline: "asc" } }, { id: "desc" }]
      : [{ updatedAt: "desc" }, { id: "desc" }];

  const [totalCount, page, statusCounts] = await Promise.all([
    prisma.application.count({ where }),
    prisma.application.findMany({
      where,
      include: { opportunity: true },
      orderBy,
      take: PAGE_SIZE + 1, // one extra row just to know whether a next page exists
      ...(currentCursor ? { cursor: { id: currentCursor }, skip: 1 } : {}),
    }),
    // Same `where` as the main query but with the status-group filter
    // stripped (baseWhere) — this is what lets Board view show an accurate
    // "N in this group" badge even though only a capped preview of that
    // group's cards is actually rendered (see ApplicationBoard's CARD_CAP).
    prisma.application.groupBy({ by: ["status"], where: baseWhere, _count: true }),
  ]);

  const hasNext = page.length > PAGE_SIZE;
  const applications = page.slice(0, PAGE_SIZE);
  const nextCursor = hasNext ? applications[applications.length - 1].id : null;

  const groupCounts: Record<string, number> = {};
  for (const row of statusCounts) {
    const key = STATUS_GROUP_FOR[row.status];
    groupCounts[key] = (groupCounts[key] ?? 0) + row._count;
  }

  const view = sp.view === "list" ? "list" : "board";
  const activeFilters = { category: sp.category ?? "", method: sp.method ?? "", sort: sp.sort ?? "", q: sp.q ?? "" };

  const searchParamsForNav = new URLSearchParams();
  if (sp.status) searchParamsForNav.set("status", sp.status);
  if (sp.category) searchParamsForNav.set("category", sp.category);
  if (sp.method) searchParamsForNav.set("method", sp.method);
  if (sp.view) searchParamsForNav.set("view", sp.view);
  if (sp.sort) searchParamsForNav.set("sort", sp.sort);
  if (sp.prev) searchParamsForNav.set("prev", sp.prev);
  if (q) searchParamsForNav.set("q", q);

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="font-display text-2xl text-ink font-semibold mb-1">Application tracker</h2>
          <p className="text-ink/65 text-sm">{totalCount} tracked application{totalCount !== 1 ? "s" : ""}</p>
        </div>
        <MotionTap>
          <Link href="/app/opportunities" className="bg-ink text-white text-sm font-semibold px-5 py-2.5 rounded-xl block">Browse opportunities</Link>
        </MotionTap>
      </div>

      <ApplicationFilters totalCount={totalCount} categoryLabels={categoryLabels} />

      {totalCount === 0 ? (
        <div className="bg-muted rounded-2xl p-10 text-center text-ink/50 text-sm">
          Nothing tracked yet — open any opportunity and hit &quot;Apply now&quot; to start tracking it here.
        </div>
      ) : applications.length === 0 ? (
        <div className="bg-muted rounded-2xl p-10 text-center text-ink/50 text-sm">No applications match these filters.</div>
      ) : view === "list" ? (
        <ApplicationListView applications={applications} categoryLabels={categoryLabels} />
      ) : (
        <ApplicationBoard applications={applications} groupCounts={groupCounts} activeFilters={activeFilters} />
      )}

      <Pagination
        basePath="/app/applications"
        searchParams={searchParamsForNav}
        currentCursor={currentCursor}
        nextCursor={nextCursor}
        hasNext={hasNext}
      />
    </div>
  );
}
