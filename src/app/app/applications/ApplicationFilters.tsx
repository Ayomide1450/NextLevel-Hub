"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LayoutList, KanbanSquare } from "lucide-react";
import LiveSearchInput from "@/components/ui/LiveSearchInput";
import MotionTap from "@/components/ui/MotionTap";
import { APPLICATION_GROUPS } from "./pipeline";

/**
 * Lightweight candidate filter bar — styled after the compact top-bar select
 * pattern in src/components/ui/OpportunityFilters.tsx, not the recruiter
 * side's heavier ApplicantFilters.tsx (saved views, CSV export — neither is
 * meaningful for a candidate's own applications). Every control writes to
 * the URL and clears cursor/prev on change, since a changed filter/sort
 * invalidates the current page position.
 */
export default function ApplicationFilters({
  totalCount,
  categoryLabels,
}: {
  totalCount: number;
  categoryLabels: Record<string, string>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const status = searchParams.get("status") ?? "";
  const category = searchParams.get("category") ?? "";
  const method = searchParams.get("method") ?? "";
  const sort = searchParams.get("sort") ?? "";
  // Board is the default view (unchanged from today's page) — only an
  // explicit ?view=list switches away from it.
  const view = searchParams.get("view") === "list" ? "list" : "board";

  function updateFilter(key: "status" | "category" | "method" | "sort", value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    params.delete("cursor");
    params.delete("prev");
    router.push(`${pathname}?${params.toString()}`);
  }

  function setView(next: "list" | "board") {
    const params = new URLSearchParams(searchParams.toString());
    params.set("view", next);
    router.push(`${pathname}?${params.toString()}`);
  }

  const selectClass = "border border-line-2 rounded-lg px-2.5 py-1.5 text-xs bg-white";

  return (
    <div className="flex flex-wrap items-center gap-2 mb-4">
      <LiveSearchInput placeholder="Search your applications..." />

      <select
        value={status}
        onChange={(e) => updateFilter("status", e.target.value)}
        className={selectClass}
        aria-label="Filter by stage"
      >
        <option value="">All stages</option>
        {APPLICATION_GROUPS.map((g) => (
          <option key={g.key} value={g.key}>{g.label}</option>
        ))}
      </select>

      <select
        value={category}
        onChange={(e) => updateFilter("category", e.target.value)}
        className={selectClass}
        aria-label="Filter by category"
      >
        <option value="">All categories</option>
        {Object.entries(categoryLabels).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </select>

      <select
        value={method}
        onChange={(e) => updateFilter("method", e.target.value)}
        className={selectClass}
        aria-label="Filter by application method"
      >
        <option value="">All applications</option>
        <option value="INTERNAL">On NextLevel Hub</option>
        <option value="EXTERNAL">Applied externally</option>
      </select>

      <select
        value={sort}
        onChange={(e) => updateFilter("sort", e.target.value)}
        className={selectClass}
        aria-label="Sort applications"
      >
        <option value="">Recently updated</option>
        <option value="deadline">Deadline soonest</option>
      </select>

      <span className="text-xs text-ink/40">{totalCount} tracked</span>

      <div className="flex items-center gap-1 ml-auto bg-muted rounded-lg p-1">
        <MotionTap>
          <button
            onClick={() => setView("board")}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${view === "board" ? "bg-white text-ink shadow-sm" : "text-ink/50 hover:text-ink"}`}
          >
            <KanbanSquare size={13} /> Board
          </button>
        </MotionTap>
        <MotionTap>
          <button
            onClick={() => setView("list")}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${view === "list" ? "bg-white text-ink shadow-sm" : "text-ink/50 hover:text-ink"}`}
          >
            <LayoutList size={13} /> List
          </button>
        </MotionTap>
      </div>
    </div>
  );
}
