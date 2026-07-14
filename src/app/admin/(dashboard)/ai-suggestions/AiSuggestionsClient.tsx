"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Sparkles } from "lucide-react";

type Draft = { id: string; title: string; organization: string; category: string; applyUrl: string };

export default function AiSuggestionsClient({ drafts }: { drafts: Draft[] }) {
  const router = useRouter();
  const [count, setCount] = useState(5);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [actingId, setActingId] = useState<string | null>(null);

  async function handleGenerate() {
    setGenerating(true);
    setError("");
    const res = await fetch("/api/admin/opportunities/generate-suggestions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ count }),
    });
    const data = await res.json();
    setGenerating(false);
    if (!res.ok) {
      setError(data.error || "Generation failed.");
      return;
    }
    router.refresh();
  }

  async function handleApprove(id: string) {
    setActingId(id);
    const res = await fetch(`/api/opportunities/${id}/approve-ai-draft`, { method: "POST" });
    const data = await res.json();
    setActingId(null);
    if (!res.ok) {
      alert(data.error);
      return;
    }
    router.refresh();
  }

  async function handleDiscard(id: string) {
    setActingId(id);
    await fetch(`/api/opportunities/${id}/discard-ai-draft`, { method: "POST" });
    setActingId(null);
    router.refresh();
  }

  return (
    <>
      <div className="bg-white border border-line rounded-2xl p-5 mb-6 flex items-center gap-3">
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
          {generating ? "Generating..." : "Generate with AI"}
        </button>
        {error && <span className="text-coral text-sm">{error}</span>}
      </div>

      {drafts.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">
          No drafts waiting — click &quot;Generate with AI&quot; to create some.
        </div>
      )}

      <div className="space-y-3">
        {drafts.map((d) => {
          const needsUrl = d.applyUrl.includes("REPLACE-ME-verify-this-url");
          return (
            <div key={d.id} className="bg-white border border-line rounded-2xl p-5 flex justify-between items-center">
              <div>
                <h3 className="font-semibold text-ink text-sm">{d.title}</h3>
                <p className="text-xs text-ink/50">{d.organization} · {d.category}</p>
                {needsUrl && <p className="text-xs text-coral mt-1">⚠ Placeholder URL — must be edited before approval</p>}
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
                  className="border border-line-2 text-ink/60 text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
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
