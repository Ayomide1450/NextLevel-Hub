"use client";
import { useState } from "react";
import { X, Search } from "lucide-react";

type SearchResult = {
  id: string;
  senderName: string;
  content: string;
  createdAt: string;
  channel: { id: string; name: string; isDm: boolean };
};

export default function ChannelSearchBar({ channelId, onClose }: { channelId: string; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);

  async function runSearch() {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(`/api/admin/channels/search?q=${encodeURIComponent(query)}&channelId=${channelId}`);
      const data = await res.json().catch(() => ({}));
      setResults(res.ok ? (data.results ?? []) : []);
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-center pt-24 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[60vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-line p-3 flex items-center gap-2 shrink-0">
          <Search size={16} className="text-ink/40 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && runSearch()}
            placeholder="Search this channel..."
            className="flex-1 text-sm outline-none"
          />
          <button onClick={onClose} className="text-ink/50 hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto p-2">
          {searching && <p className="text-xs text-ink/40 px-2 py-2">Searching...</p>}
          {!searching && results.length === 0 && query && <p className="text-xs text-ink/40 px-2 py-2">No matches.</p>}
          {results.map((r) => (
            <div key={r.id} className="px-2.5 py-2 rounded-lg hover:bg-muted">
              <div className="text-[11px] text-ink/50 font-semibold">{r.senderName} · {new Date(r.createdAt).toLocaleString()}</div>
              <div className="text-sm text-ink truncate">{r.content}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
