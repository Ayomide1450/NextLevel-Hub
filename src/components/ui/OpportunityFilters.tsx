"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Compact top-bar filters — Category/Country/Sort as native selects, Remote
 * as a toggle button. Replaces the earlier sidebar-of-pills version: a
 * dropdown stays the same (small) width no matter how many options it has,
 * where a pill list grows with the option count — the sidebar approach was
 * eating a fixed 230px column on every screen size just to hold that list.
 * Selects collapse to their current value, so the whole filter row fits in
 * one compact horizontal band and wraps naturally on narrow screens with no
 * drawer/overlay machinery needed.
 */
export default function OpportunityFilters({
  categoryLabels,
  countries,
}: {
  categoryLabels: Record<string, string>;
  countries: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const category = searchParams.get("category") ?? "";
  const country = searchParams.get("country") ?? "";
  const remote = searchParams.get("remote") === "1";
  const sort = searchParams.get("sort") ?? "";
  const q = searchParams.get("q") ?? "";

  function updateParam(key: string, value: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  }

  const selectClass = "border-[1.5px] border-line-2 rounded-xl px-3.5 py-2.5 text-sm bg-white text-ink/80";

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <select aria-label="Filter by category" value={category} onChange={(e) => updateParam("category", e.target.value || null)} className={selectClass}>
        <option value="">All categories</option>
        {Object.entries(categoryLabels).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </select>

      {countries.length > 0 && (
        <select aria-label="Filter by country" value={country} onChange={(e) => updateParam("country", e.target.value || null)} className={selectClass}>
          <option value="">All countries</option>
          {countries.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      )}

      <button
        type="button"
        onClick={() => updateParam("remote", remote ? null : "1")}
        className={`text-sm px-3.5 py-2.5 rounded-xl border-[1.5px] transition-colors ${
          remote ? "font-semibold text-ink bg-gold border-gold" : "text-ink/65 bg-white border-line-2 hover:border-ink/30"
        }`}
      >
        Remote only
      </button>

      <select aria-label="Sort by" value={sort} onChange={(e) => updateParam("sort", e.target.value || null)} className={selectClass}>
        <option value="">{q ? "Relevance" : "Newest"}</option>
        {q && <option value="newest">Newest</option>}
        <option value="closing">Closing soon</option>
      </select>
    </div>
  );
}
