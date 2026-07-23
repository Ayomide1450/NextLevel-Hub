"use client";
import { useState } from "react";

export default function BackfillEmbeddingsButton() {
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);

  async function run() {
    setLoading(true);
    setStatus("Processing...");
    const res = await fetch("/api/admin/backfill-embeddings", { method: "POST" });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setStatus(data.error || "Failed.");
      return;
    }
    setStatus(
      data.remaining === 0
        ? `Done — processed ${data.processed}, all caught up.`
        : `Processed ${data.processed} — click again for more.`
    );
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-5 mb-8">
      <h3 className="text-sm font-semibold text-ink mb-1">Semantic search backfill</h3>
      <p className="text-xs text-ink/50 mb-3">Generates embeddings for published opportunities that don&apos;t have one yet (25 at a time — click repeatedly until caught up).</p>
      <button onClick={run} disabled={loading} className="bg-ink text-white text-xs font-semibold px-4 py-2 rounded-lg disabled:opacity-60">
        {loading ? "Working..." : "Run backfill batch"}
      </button>
      {status && <p className="text-xs text-ink/65 mt-2">{status}</p>}
    </div>
  );
}
