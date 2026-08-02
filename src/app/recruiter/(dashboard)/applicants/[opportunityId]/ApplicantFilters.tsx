"use client";
import { useState, useEffect, useCallback } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { GENDER_OPTIONS } from "@/lib/options";
import { PIPELINE_COLUMNS } from "./pipeline";
import { LayoutList, KanbanSquare, Download, Bookmark, X, Search } from "lucide-react";

type SavedView = { id: string; name: string; filters: { status?: string; gender?: string; sort?: string; view?: string } };

// Server-driven filtering — every change here navigates to a new URL and
// lets the server component re-query with the new where/cursor, rather than
// filtering an already-fully-loaded array client-side (the old KanbanBoard
// gender filter's approach, which only works because it had already loaded
// everything unpaginated).
export default function ApplicantFilters({ totalCount, opportunityId }: { totalCount: number; opportunityId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const status = searchParams.get("status") ?? "";
  const gender = searchParams.get("gender") ?? "";
  const view = searchParams.get("view") ?? "list";
  const sort = searchParams.get("sort") ?? "match";
  const q = searchParams.get("q") ?? "";

  const [savedViews, setSavedViews] = useState<SavedView[]>([]);
  const [savingView, setSavingView] = useState(false);
  const [newViewName, setNewViewName] = useState("");
  // Local draft, debounced into the URL — typing shouldn't trigger a
  // server re-query on every keystroke the way the dropdowns' onChange does.
  const [searchDraft, setSearchDraft] = useState(q);

  useEffect(() => {
    setSearchDraft(q); // stay in sync if the URL changes from elsewhere (e.g. a saved view)
  }, [q]);

  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === q) return;
    const timeout = setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());
      if (trimmed) params.set("q", trimmed);
      else params.delete("q");
      params.delete("cursor");
      params.delete("prev");
      router.push(`${pathname}?${params.toString()}`);
    }, 350);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchDraft]);

  const loadSavedViews = useCallback(() => {
    fetch("/api/recruiter/saved-views")
      .then((res) => (res.ok ? res.json() : { views: [] }))
      .then((data) => setSavedViews(data.views || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadSavedViews();
  }, [loadSavedViews]);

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

  function applySavedView(view: SavedView) {
    const params = new URLSearchParams();
    if (view.filters.status) params.set("status", view.filters.status);
    if (view.filters.gender) params.set("gender", view.filters.gender);
    if (view.filters.sort) params.set("sort", view.filters.sort);
    if (view.filters.view) params.set("view", view.filters.view);
    router.push(`${pathname}?${params.toString()}`);
  }

  async function saveCurrentView() {
    const name = newViewName.trim();
    if (!name) return;
    setSavingView(true);
    try {
      const res = await fetch("/api/recruiter/saved-views", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, filters: { status, gender, sort, view } }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "Couldn't save this view.");
        return;
      }
      setNewViewName("");
      loadSavedViews();
    } finally {
      setSavingView(false);
    }
  }

  async function deleteSavedView(id: string) {
    setSavedViews((views) => views.filter((v) => v.id !== id)); // optimistic
    await fetch(`/api/recruiter/saved-views/${id}`, { method: "DELETE" }).catch(() => {});
  }

  const exportUrl = (() => {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (gender) params.set("gender", gender);
    if (sort) params.set("sort", sort);
    if (q) params.set("q", q);
    const qs = params.toString();
    return `/api/recruiter/applicants/${opportunityId}/export${qs ? `?${qs}` : ""}`;
  })();

  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink/30 pointer-events-none" />
          <input
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Search name or email..."
            aria-label="Search applicants by name or email"
            className="border border-line-2 rounded-lg pl-7 pr-2.5 py-1.5 text-xs bg-white w-48"
          />
        </div>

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

        <a
          href={exportUrl}
          className="flex items-center gap-1.5 border border-line-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-ink/60 hover:text-ink hover:border-ink transition-colors"
          title="Export the current filtered list as CSV"
        >
          <Download size={13} /> Export CSV
        </a>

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

      <div className="flex flex-wrap items-center gap-1.5">
        <Bookmark size={12} className="text-ink/30 flex-shrink-0" />
        {savedViews.map((v) => (
          <span key={v.id} className="flex items-center gap-1 bg-muted text-ink/65 text-[11px] font-semibold pl-2.5 pr-1.5 py-1 rounded-full">
            <button onClick={() => applySavedView(v)} className="hover:text-ink">{v.name}</button>
            <button onClick={() => deleteSavedView(v.id)} aria-label={`Delete saved view ${v.name}`} className="text-ink/30 hover:text-coral">
              <X size={11} />
            </button>
          </span>
        ))}
        <input
          value={newViewName}
          onChange={(e) => setNewViewName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveCurrentView(); } }}
          placeholder="Save current filters as..."
          aria-label="Name for a new saved view"
          className="border border-line-2 rounded-full px-2.5 py-1 text-[11px] w-40"
        />
        <button
          onClick={saveCurrentView}
          disabled={savingView || !newViewName.trim()}
          className="text-[11px] font-semibold text-teal disabled:opacity-40"
        >
          {savingView ? "Saving..." : "Save"}
        </button>
      </div>
    </div>
  );
}
