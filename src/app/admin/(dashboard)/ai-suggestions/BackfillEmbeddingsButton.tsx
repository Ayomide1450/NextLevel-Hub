"use client";
import { useState } from "react";

export default function BackfillEmbeddingsButton() {
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);

  async function run() {
    setLoading(true);
    setStatus("Processing...");
    const res = await fetch("/api/admin/backfill-embeddings", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setStatus(data.error || "Couldn't run the backfill — please try again.");
      return;
    }
    const failedNote = data.failed > 0 ? ` (${data.failed} failed — check /admin/ops)` : "";
    setStatus(
      data.remaining === 0
        ? `Done — ${data.succeeded} succeeded${failedNote}, all caught up.`
        : `${data.succeeded} succeeded${failedNote} — click again for more.`
    );
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-5 mb-8">
      <h3 className="text-sm font-semibold text-ink mb-1">Semantic search backfill</h3>
      <p className="text-xs text-ink/50 mb-3">Generates embeddings for published opportunities that don&apos;t have one yet (25 at a time). This also runs automatically once a day — use this button to catch up sooner, not because it&apos;s required.</p>
      <button onClick={run} disabled={loading} className="bg-ink text-white text-xs font-semibold px-4 py-2 rounded-lg disabled:opacity-60">
        {loading ? "Working..." : "Run backfill batch"}
      </button>
      {status && <p className="text-xs text-ink/65 mt-2">{status}</p>}
    </div>
  );
}
