"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Sparkles, Search, AlertTriangle } from "lucide-react";
import { categoryLabels } from "@/lib/opportunity-category-labels";

type Draft = { id: string; title: string; organization: string; category: string; applyUrl: string };

export default function AiSuggestionsClient({ drafts }: { drafts: Draft[] }) {
  const router = useRouter();
  const [count, setCount] = useState(5);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [actingId, setActingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  async function handleGenerate() {
    setGenerating(true);
    setError("");
    const res = await fetch("/api/admin/opportunities/generate-suggestions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ count }),
    });
    const data = await res.json().catch(() => ({}));
    setGenerating(false);
    if (!res.ok) {
      setError(data.error || "Couldn't generate suggestions — please try again.");
      return;
    }
    router.refresh();
  }

  async function handleLiveSearch() {
    if (!searchQuery.trim()) return;
    setSearching(true);
    setSearchError("");
    const res = await fetch("/api/admin/opportunities/generate-suggestions-live", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: searchQuery }),
    });
    const data = await res.json().catch(() => ({}));
    setSearching(false);
    if (!res.ok) {
      setSearchError(data.error || "Couldn't run that search — please try again.");
      return;
    }
    setSearchQuery("");
    router.refresh();
  }

  async function handleApprove(id: string) {
    setActingId(id);
    const res = await fetch(`/api/opportunities/${id}/approve-ai-draft`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setActingId(null);
    if (!res.ok) {
      alert(data.error || "Couldn't approve this draft — please try again.");
      return;
    }
    router.refresh();
  }

  async function handleDiscard(id: string) {
    setActingId(id);
    const res = await fetch(`/api/opportunities/${id}/discard-ai-draft`, { method: "POST" });
    setActingId(null);
    if (!res.ok) {
      alert((await res.json().catch(() => ({}))).error || "Couldn't discard this draft — please try again.");
      return;
    }
    router.refresh();
  }

  return (
    <>
      <div className="grid md:grid-cols-2 gap-4 mb-6">
        <div className="bg-white border border-line rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-ink mb-1">From AI&apos;s own knowledge</h3>
          <p className="text-xs text-ink/50 mb-3">No web search — drafts based on training data alone. Faster, but can&apos;t confirm anything is current.</p>
          <div className="flex items-center gap-3">
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="border border-line-2 rounded-lg px-3 py-2 text-sm bg-white"
            >
              {[3, 5, 10].map((n) => <option key={n} value={n}>{n} suggestions</option>)}
            </select>
            <button
              onClick={handleGenerate}
              disabled={generating}
              className="flex items-center gap-1.5 bg-ink text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-60"
            >
              <Sparkles size={15} />
              {generating ? "Generating..." : "Generate"}
            </button>
          </div>
          {error && <p className="text-coral text-xs mt-2">{error}</p>}
        </div>

        <div className="bg-white border border-line rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-ink mb-1">Search the live web</h3>
          <p className="text-xs text-ink/50 mb-3">Real current search results, extracted by AI — grounded in actual pages, not guessed.</p>
          <div className="flex items-center gap-2">
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="e.g. scholarships open to Nigerian students 2026"
              className="flex-1 border border-line-2 rounded-lg px-3 py-2 text-sm"
            />
            <button
              onClick={handleLiveSearch}
              disabled={searching || !searchQuery.trim()}
              className="flex items-center gap-1.5 bg-teal text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-60 whitespace-nowrap"
            >
              <Search size={15} />
              {searching ? "Searching..." : "Search"}
            </button>
          </div>
          {searchError && <p className="text-coral text-xs mt-2">{searchError}</p>}
        </div>
      </div>

      {drafts.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">
          No drafts waiting — generate some with either option above.
        </div>
      )}

      <div className="space-y-3">
        {drafts.map((d) => {
          const needsUrl = d.applyUrl.includes("REPLACE-ME-verify-this-url");
          return (
            <div key={d.id} className="bg-white border border-line rounded-2xl p-5 flex justify-between items-center">
              <div>
                <h3 className="font-semibold text-ink text-sm">{d.title}</h3>
                <p className="text-xs text-ink/50">{d.organization} · {categoryLabels[d.category] ?? d.category}</p>
                {needsUrl && (
                  <p className="text-xs text-coral mt-1 flex items-center gap-1">
                    <AlertTriangle size={12} /> Placeholder URL — must be edited before approval
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                <Link href={`/admin/opportunities/${d.id}/edit`} className="text-teal font-semibold text-xs px-3 py-2">
                  Edit
                </Link>
                <button
                  onClick={() => handleApprove(d.id)}
                  disabled={actingId === d.id}
                  className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
                >
                  Approve
                </button>
                <button
                  onClick={() => handleDiscard(d.id)}
                  disabled={actingId === d.id}
                  className="border border-line-2 text-ink/65 text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
                >
                  Discard
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
