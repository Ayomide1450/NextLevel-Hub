import Link from "next/link";
import ApplicationCard from "@/components/ui/ApplicationCard";
import { Stagger, StaggerItem } from "@/components/ui/Stagger";
import MotionTap from "@/components/ui/MotionTap";
import { APPLICATION_GROUPS, STATUS_GROUP_FOR } from "./pipeline";

// Caps what's actually rendered per column — the concrete fix for "10+
// interested applications will be messed up." The column badge still shows
// the TRUE count (from page.tsx's groupBy query, not this capped render),
// so a candidate always sees the real number even when only previewing a
// slice of it; "View all N" hands off to the searchable/sortable/paginated
// List view, pre-filtered to that one group.
const CARD_CAP = 6;

type BoardApplication = {
  id: string;
  status: string;
  withdrawnAt: Date | null;
  opportunity: { title: string; organization: string; applicationMethod: string };
};

function viewAllHref(groupKey: string, activeFilters: Record<string, string>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(activeFilters)) {
    if (value) params.set(key, value);
  }
  params.set("status", groupKey);
  params.set("view", "list");
  return `/app/applications?${params.toString()}`;
}

export default function ApplicationBoard({
  applications,
  groupCounts,
  activeFilters,
}: {
  applications: BoardApplication[];
  groupCounts: Record<string, number>;
  activeFilters: Record<string, string>;
}) {
  return (
    <Stagger viewTriggered={false} className="flex gap-4 overflow-x-auto pb-4 -mx-1 px-1">
      {APPLICATION_GROUPS.map((g) => {
        const items = applications.filter((a) => STATUS_GROUP_FOR[a.status] === g.key);
        const trueCount = groupCounts[g.key] ?? items.length;
        const shown = items.slice(0, CARD_CAP);
        const hiddenCount = trueCount - shown.length;

        return (
          <StaggerItem key={g.key} className="flex-shrink-0 w-[280px]">
            <div className="flex items-center justify-between mb-3 px-1">
              <h3 className="font-mono text-[11px] uppercase tracking-[0.1em] text-ink/50">{g.label}</h3>
              <span className="font-mono text-[11px] font-semibold bg-muted text-ink/65 w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0">
                {trueCount}
              </span>
            </div>
            <div className="min-h-[80px]">
              {shown.length === 0 && (
                <div className="border-2 border-dashed border-line rounded-2xl h-20 flex items-center justify-center text-xs text-ink/30">
                  Nothing here yet
                </div>
              )}
              {shown.map((a) => (
                <ApplicationCard
                  key={a.id}
                  id={a.id}
                  name={a.opportunity.title}
                  org={a.opportunity.organization}
                  status={a.status}
                  applicationMethod={a.opportunity.applicationMethod}
                  withdrawn={!!a.withdrawnAt}
                />
              ))}
              {hiddenCount > 0 && (
                <MotionTap>
                  <Link
                    href={viewAllHref(g.key, activeFilters)}
                    className="block text-center text-xs font-semibold text-teal py-2 hover:underline"
                  >
                    View all {trueCount} in {g.label} →
                  </Link>
                </MotionTap>
              )}
            </div>
          </StaggerItem>
        );
      })}
    </Stagger>
  );
}
