import Link from "next/link";
import ApplicationMethodBadge from "@/components/ui/ApplicationMethodBadge";
import { Stagger, StaggerItem } from "@/components/ui/Stagger";
import { APPLICATION_GROUPS, STATUS_GROUP_FOR } from "./pipeline";

type ListApplication = {
  id: string;
  status: string;
  updatedAt: Date;
  withdrawnAt: Date | null;
  opportunity: { title: string; organization: string; category: string; applicationMethod: string; deadline: Date | null };
};

function formatDate(d: Date | null) {
  if (!d) return "No deadline";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

const groupLabel = (status: string) => APPLICATION_GROUPS.find((g) => g.key === STATUS_GROUP_FOR[status])?.label ?? status;

// Full-detail alternative to the capped Board view — this is where volume
// actually gets handled: sortable/filterable/searchable via ApplicationFilters,
// paginated via Pagination.tsx, one row per application instead of a card.
export default function ApplicationListView({
  applications,
  categoryLabels,
}: {
  applications: ListApplication[];
  categoryLabels: Record<string, string>;
}) {
  return (
    <Stagger viewTriggered={false} className="bg-white border border-line rounded-2xl overflow-hidden">
      {applications.map((a, i) => (
        <StaggerItem key={a.id}>
          <Link
            href={`/app/applications/${a.id}`}
            className={`flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 px-5 py-4 hover:bg-muted/60 transition-colors ${i < applications.length - 1 ? "border-b border-line" : ""}`}
          >
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-ink truncate">{a.opportunity.title}</div>
              <div className="text-xs text-ink/50 truncate">{a.opportunity.organization}</div>
              <ApplicationMethodBadge applicationMethod={a.opportunity.applicationMethod} withdrawn={!!a.withdrawnAt} className="mt-1" />
            </div>
            <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md bg-muted text-ink/65 shrink-0">
              {categoryLabels[a.opportunity.category] ?? a.opportunity.category}
            </span>
            <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md bg-teal/10 text-teal shrink-0">
              {groupLabel(a.status)}
            </span>
            <div className="text-xs text-ink/50 shrink-0 sm:text-right sm:w-[110px]">
              <div>Closes {formatDate(a.opportunity.deadline)}</div>
              <div className="text-ink/35">Updated {formatDate(a.updatedAt)}</div>
            </div>
          </Link>
        </StaggerItem>
      ))}
    </Stagger>
  );
}
