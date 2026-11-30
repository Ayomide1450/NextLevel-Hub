"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function CrawlUrlForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);

  async function run() {
    if (!url.trim()) return;
    setLoading(true);
    setStatus("Crawling...");
    const res = await fetch("/api/admin/crawl-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: url.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setStatus(data.error || "Couldn't crawl that URL — please try again.");
      return;
    }
    setStatus(
      data.itemsNew + data.itemsUpdated === 0
        ? "Crawled — no importable opportunity was found on that page."
        : `Crawled: ${data.itemsNew} new, ${data.itemsUpdated} updated${data.itemsNeedsReview ? `, ${data.itemsNeedsReview} flagged for review` : ""}. Check /admin/opportunities.`
    );
    setUrl("");
    router.refresh();
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-5 mb-6">
      <h3 className="text-sm font-semibold text-ink mb-1">Crawl a URL now</h3>
      <p className="text-xs text-ink/50 mb-3">
        Paste any opportunity listing page — fetched and AI-extracted immediately, same pipeline as the
        scheduled source crawl, landing as an AI_DRAFT for review below (ad-hoc crawls never auto-publish).
        Doesn&apos;t need to be a configured source.
      </p>
      <div className="flex gap-2">
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com/scholarship-listing"
          className="flex-1 border border-line rounded-lg px-3 py-2 text-sm"
          disabled={loading}
        />
        <button
          onClick={run}
          disabled={loading || !url.trim()}
          className="bg-ink text-white text-xs font-semibold px-4 py-2 rounded-lg disabled:opacity-60 whitespace-nowrap"
        >
          {loading ? "Working..." : "Crawl now"}
        </button>
      </div>
      {status && <p className="text-xs text-ink/65 mt-2">{status}</p>}
    </div>
  );
}
