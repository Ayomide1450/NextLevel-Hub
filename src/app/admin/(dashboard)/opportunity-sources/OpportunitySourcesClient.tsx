"use client";
import { useState } from "react";

type Source = {
  id: string;
  name: string;
  url: string;
  method: string;
  extractionHints: string | null;
  isActive: boolean;
  crawlFrequencyHours: number;
  lastCrawledAt: string | null;
  autoPublish: boolean;
  createdAt: string;
  updatedAt: string;
};

export default function OpportunitySourcesClient({ initialSources }: { initialSources: Source[] }) {
  const [sources, setSources] = useState(initialSources);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [method, setMethod] = useState("HTML");
  const [hints, setHints] = useState("");
  const [frequency, setFrequency] = useState("24");
  const [autoPublish, setAutoPublish] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function addSource() {
    setError("");
    if (!name.trim() || !url.trim()) {
      setError("Name and URL are required.");
      return;
    }
    setSaving(true);
    const res = await fetch("/api/admin/opportunity-sources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, url, method, extractionHints: hints, crawlFrequencyHours: Number(frequency), autoPublish }),
    });
    setSaving(false);
    if (!res.ok) {
      const data = await res.json();
      setError(data.error || "Something went wrong.");
      return;
    }
    const created = await res.json();
    setSources((prev) => [{ ...created }, ...prev]);
    setName("");
    setUrl("");
    setMethod("HTML");
    setHints("");
    setFrequency("24");
    setAutoPublish(false);
  }

  async function patchSource(source: Source, body: Record<string, unknown>, onSuccess?: (updated: Source) => void) {
    const res = await fetch(`/api/admin/opportunity-sources/${source.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) return;
    const updated = await res.json();
    setSources((prev) => prev.map((s) => (s.id === source.id ? updated : s)));
    onSuccess?.(updated);
  }

  const toggleActive = (source: Source) => patchSource(source, { isActive: !source.isActive });
  const toggleAutoPublish = (source: Source) => patchSource(source, { autoPublish: !source.autoPublish });

  return (
    <div className="space-y-6">
      <div className="bg-white border border-line rounded-2xl p-6 space-y-3.5">
        <h3 className="text-sm font-semibold text-ink">Add a source</h3>
        {error && <div className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5">{error}</div>}
        <div className="grid sm:grid-cols-2 gap-3.5">
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Chevening Scholarships" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">URL</label>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={method === "RSS" ? "https://.../feed" : "https://..."} className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-3.5">
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Method</label>
            <select value={method} onChange={(e) => setMethod(e.target.value)} className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-white">
              <option value="HTML">HTML — crawl the page itself</option>
              <option value="RSS">RSS — read the feed, crawl new entries</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Crawl frequency (hours)</label>
            <input type="number" min="1" value={frequency} onChange={(e) => setFrequency(e.target.value)} className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
          </div>
        </div>
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Extraction hints (optional)</label>
          <input value={hints} onChange={(e) => setHints(e.target.value)} placeholder="e.g. eligibility is usually under a 'Who can apply' heading" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
        </div>
        <label className="flex items-start gap-2.5 text-[13px] text-ink/70 cursor-pointer">
          <input type="checkbox" checked={autoPublish} onChange={(e) => setAutoPublish(e.target.checked)} className="mt-0.5" />
          <span>
            <span className="font-semibold text-ink">Auto-publish from this source</span> — listings go live without review{" "}
            <span className="text-ink/50">(only when fully verified: still open, valid apply link, no duplicates). Everything else still queues for review. Leave off unless you trust this source.</span>
          </span>
        </label>
        <div>
          <button onClick={addSource} disabled={saving} className="bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl disabled:opacity-60">
            {saving ? "Adding..." : "Add source"}
          </button>
        </div>
      </div>

      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Method</th>
                <th className="px-5 py-3">Frequency</th>
                <th className="px-5 py-3">Last crawled</th>
                <th className="px-5 py-3">Next crawl</th>
                <th className="px-5 py-3">Auto-publish</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {sources.map((s) => {
                const nextCrawlAt = s.lastCrawledAt ? new Date(new Date(s.lastCrawledAt).getTime() + s.crawlFrequencyHours * 3600 * 1000) : null;
                const dueNow = !s.lastCrawledAt || (nextCrawlAt ? nextCrawlAt.getTime() <= Date.now() : false);
                return (
                <tr key={s.id} className="border-t border-line">
                  <td className="px-5 py-3">
                    <div className="font-medium text-ink">{s.name}</div>
                    <a href={s.url} target="_blank" rel="noreferrer" className="text-[11px] text-ink/50 hover:text-teal break-all">{s.url}</a>
                  </td>
                  <td className="px-5 py-3 text-ink/65 font-mono text-xs">{s.method}</td>
                  <td className="px-5 py-3 text-ink/65 text-xs">every {s.crawlFrequencyHours}h</td>
                  <td className="px-5 py-3 text-ink/65 text-xs">{s.lastCrawledAt ? new Date(s.lastCrawledAt).toLocaleDateString() : "Never"}</td>
                  <td className="px-5 py-3 text-xs">
                    {!s.isActive ? <span className="text-ink/30">—</span> : dueNow ? <span className="text-teal font-semibold">Due now</span> : <span className="text-ink/65">{nextCrawlAt?.toLocaleDateString()}</span>}
                  </td>
                  <td className="px-5 py-3">
                    <button
                      onClick={() => toggleAutoPublish(s)}
                      className={`font-mono text-[11px] font-semibold px-2 py-1 rounded-md ${s.autoPublish ? "bg-gold/20 text-gold-deep" : "bg-muted text-ink/50"}`}
                      title={s.autoPublish ? "Listings from this source publish without review when fully verified" : "Listings queue for review"}
                    >
                      {s.autoPublish ? "Trusted" : "Review"}
                    </button>
                  </td>
                  <td className="px-5 py-3">
                    <span className={`font-mono text-[11px] font-semibold px-2 py-1 rounded-md ${s.isActive ? "bg-teal/10 text-teal" : "bg-muted text-ink/50"}`}>
                      {s.isActive ? "Active" : "Paused"}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button onClick={() => toggleActive(s)} className="text-xs font-semibold text-ink/70 hover:text-ink underline">
                      {s.isActive ? "Pause" : "Resume"}
                    </button>
                  </td>
                </tr>
                );
              })}
              {sources.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-5 py-8 text-center text-ink/50 text-sm">No sources configured yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-[12.5px] text-ink/50 leading-relaxed">
        Due sources are crawled automatically on the daily scheduled run (plus hourly when the external health-check ping fires).
        &quot;Next crawl&quot; is computed from each source&apos;s own frequency — <span className="text-teal font-semibold">Due now</span> means the next run will pick it up.
      </p>
    </div>
  );
}
