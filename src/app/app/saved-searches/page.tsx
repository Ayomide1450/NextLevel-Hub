"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { Trash2, Search } from "lucide-react";

type Search = { id: string; label: string; query: string | null; category: string | null };

export default function SavedSearchesPage() {
  const [searches, setSearches] = useState<Search[] | null>(null);

  useEffect(() => {
    fetch("/api/saved-searches")
      .then((res) => res.json())
      .then((data) => setSearches(data.searches))
      .catch(() => setSearches([]));
  }, []);

  async function handleDelete(id: string) {
    setSearches((prev) => prev?.filter((s) => s.id !== id) ?? null);
    await fetch(`/api/saved-searches/${id}`, { method: "DELETE" });
  }

  function searchUrl(s: Search) {
    const params = new URLSearchParams();
    if (s.query) params.set("q", s.query);
    if (s.category) params.set("category", s.category);
    return `/app/opportunities?${params.toString()}`;
  }

  return (
    <div className="max-w-2xl">
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Saved Searches</h2>
      <p className="text-sm text-ink/65 mb-6">Quickly re-run a search or filter you&apos;ve saved before.</p>

      {searches === null && <p className="text-sm text-ink/40">Loading...</p>}
      {searches?.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">
          No saved searches yet — go to{" "}
          <Link href="/app/opportunities" className="text-teal font-semibold">Opportunities</Link>, search or filter for something, then click &quot;Save this search.&quot;
        </div>
      )}
      <div className="space-y-2">
        {searches?.map((s) => (
          <div key={s.id} className="bg-white border border-line rounded-xl p-4 flex justify-between items-center">
            <Link href={searchUrl(s)} className="flex items-center gap-2 text-sm font-medium text-ink hover:text-teal">
              <Search size={14} /> {s.label}
            </Link>
            <button onClick={() => handleDelete(s.id)} aria-label="Delete saved search" className="text-ink/30 hover:text-coral">
              <Trash2 size={15} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
