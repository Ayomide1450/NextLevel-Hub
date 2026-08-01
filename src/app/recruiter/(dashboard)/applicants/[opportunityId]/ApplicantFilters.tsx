"use client";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { GENDER_OPTIONS } from "@/lib/options";
import { PIPELINE_COLUMNS } from "./pipeline";
import { LayoutList, KanbanSquare } from "lucide-react";

// Server-driven filtering — every change here navigates to a new URL and
// lets the server component re-query with the new where/cursor, rather than
// filtering an already-fully-loaded array client-side (the old KanbanBoard
// gender filter's approach, which only works because it had already loaded
// everything unpaginated).
export default function ApplicantFilters({ totalCount }: { totalCount: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const status = searchParams.get("status") ?? "";
  const gender = searchParams.get("gender") ?? "";
  const view = searchParams.get("view") ?? "list";
  const sort = searchParams.get("sort") ?? "match";

  function updateFilter(key: "status" | "gender" | "sort", value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    // A changed filter/sort invalidates the current page position.
    params.delete("cursor");
    params.delete("prev");
    router.push(`${pathname}?${params.toString()}`);
  }

  function setView(next: "list" | "board") {
    const params = new URLSearchParams(searchParams.toString());
    params.set("view", next);
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <div className="flex flex-wrap items-center gap-2 mb-4">
      <select
        value={status}
        onChange={(e) => updateFilter("status", e.target.value)}
        className="border border-line-2 rounded-lg px-2.5 py-1.5 text-xs bg-white"
        aria-label="Filter by pipeline stage"
      >
        <option value="">All stages</option>
        {PIPELINE_COLUMNS.map((col) => (
          <option key={col.key} value={col.key}>{col.label}</option>
        ))}
      </select>

      <select
        value={gender}
        onChange={(e) => updateFilter("gender", e.target.value)}
        className="border border-line-2 rounded-lg px-2.5 py-1.5 text-xs bg-white"
        aria-label="Filter by gender"
      >
        <option value="">All genders</option>
        {GENDER_OPTIONS.map((g) => (
          <option key={g} value={g}>{g}</option>
        ))}
      </select>

      <select
        value={sort}
        onChange={(e) => updateFilter("sort", e.target.value)}
        className="border border-line-2 rounded-lg px-2.5 py-1.5 text-xs bg-white"
        aria-label="Sort applicants"
      >
        <option value="match">Best match first</option>
        <option value="recent">Most recent first</option>
      </select>

      <span className="text-xs text-ink/40 ml-1">{totalCount} match{totalCount === 1 ? "" : "es"}</span>

      <div className="flex items-center gap-1 ml-auto bg-muted rounded-lg p-1">
        <button
          onClick={() => setView("list")}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${view === "list" ? "bg-white text-ink shadow-sm" : "text-ink/50 hover:text-ink"}`}
        >
          <LayoutList size={13} /> List
        </button>
        <button
          onClick={() => setView("board")}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${view === "board" ? "bg-white text-ink shadow-sm" : "text-ink/50 hover:text-ink"}`}
        >
          <KanbanSquare size={13} /> Board
        </button>
      </div>
    </div>
  );
}
