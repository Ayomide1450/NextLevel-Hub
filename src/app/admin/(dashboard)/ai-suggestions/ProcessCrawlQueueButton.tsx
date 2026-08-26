"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ProcessCrawlQueueButton() {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);

  async function run() {
    setLoading(true);
    setStatus("Processing...");
    const res = await fetch("/api/admin/process-crawl-queue", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setStatus(data.error || "Couldn't process the crawl queue — please try again.");
      return;
    }
    setStatus(
      data.processed === 0
        ? "Nothing new in the crawl queue — check back after tonight's crawl runs."
        : `Processed ${data.processed} crawled page(s): ${data.itemsNew} new, ${data.itemsUpdated} updated, ${data.itemsDuplicate} duplicate, ${data.itemsExpired} expired, ${data.itemsFailed} failed${data.itemsNeedsReview ? `, ${data.itemsNeedsReview} flagged for review` : ""}. Full history: /admin/crawler-monitoring.`
    );
    router.refresh();
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-5 mb-6">
      <h3 className="text-sm font-semibold text-ink mb-1">Crawl queue (Crawl4AI)</h3>
      <p className="text-xs text-ink/50 mb-3">
        Turns pages crawled overnight into reviewable drafts below — same mandatory-field, Nigeria-first extraction as live search.
      </p>
      <button onClick={run} disabled={loading} className="bg-ink text-white text-xs font-semibold px-4 py-2 rounded-lg disabled:opacity-60">
        {loading ? "Working..." : "Process crawl queue"}
      </button>
      {status && <p className="text-xs text-ink/65 mt-2">{status}</p>}
    </div>
  );
}
