"use client";
import { useState, useEffect, useCallback } from "react";
import { titleCase } from "@/lib/format-enum";

const AUDIENCE_LABEL: Record<string, string> = {
  ALL: "All users",
  USER: "Free users",
  PREMIUM: "Premium users",
};

type Campaign = {
  id: string;
  title: string;
  message: string;
  audience: string;
  status: string;
  scheduledAt: string | null;
  sentAt: string | null;
};

export default function CampaignsClient() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [form, setForm] = useState({ title: "", message: "", audience: "ALL", scheduledAt: "" });
  const [creating, setCreating] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/admin/campaigns")
      .then((res) => (res.ok ? res.json() : { campaigns: [] }))
      .then((data) => setCampaigns(data.campaigns ?? []));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    const res = await fetch("/api/admin/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    setCreating(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "Couldn't save this campaign — please try again.");
      return;
    }
    setForm({ title: "", message: "", audience: "ALL", scheduledAt: "" });
    load();
  }

  async function handleSend(id: string) {
    setSendingId(id);
    const res = await fetch(`/api/admin/campaigns/${id}/send`, { method: "POST" });
    setSendingId(null);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "Couldn't send this campaign — please try again.");
    }
    load();
  }

  return (
    <>
      <form onSubmit={handleCreate} className="bg-white border border-line rounded-2xl p-6 mb-8 grid gap-3">
        <input
          placeholder="Internal title"
          required
          value={form.title}
          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          className="border border-line-2 rounded-lg px-3 py-2 text-sm"
        />
        <textarea
          placeholder="Message users will see"
          required
          rows={2}
          value={form.message}
          onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
          className="border border-line-2 rounded-lg px-3 py-2 text-sm"
        />
        <div className="flex gap-3">
          <select
            value={form.audience}
            onChange={(e) => setForm((f) => ({ ...f, audience: e.target.value }))}
            className="border border-line-2 rounded-lg px-3 py-2 text-sm bg-white"
          >
            <option value="ALL">All users</option>
            <option value="USER">Free users</option>
            <option value="PREMIUM">Premium users</option>
          </select>
          <input
            type="datetime-local"
            value={form.scheduledAt}
            onChange={(e) => setForm((f) => ({ ...f, scheduledAt: e.target.value }))}
            className="border border-line-2 rounded-lg px-3 py-2 text-sm flex-1"
          />
        </div>
        <button
          type="submit"
          disabled={creating}
          className="bg-ink text-white rounded-lg py-2.5 text-sm font-semibold disabled:opacity-60"
        >
          {creating ? "Saving..." : "Save campaign"}
        </button>
      </form>

      {campaigns.map((c) => (
        <div key={c.id} className="bg-white border border-line rounded-2xl p-5 mb-3 flex justify-between items-start">
          <div>
            <div className="font-semibold text-ink text-sm">{c.title}</div>
            <div className="text-ink/50 text-xs mt-1">{AUDIENCE_LABEL[c.audience] ?? c.audience} · {titleCase(c.status)}</div>
            {c.status === "PENDING_APPROVAL" && (
              <div className="text-gold-deep text-xs mt-1">Awaiting Master approval — hasn&apos;t gone out yet.</div>
            )}
          </div>
          {c.status !== "SENT" && c.status !== "PENDING_APPROVAL" && (
            <button
              onClick={() => handleSend(c.id)}
              disabled={sendingId === c.id}
              className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
            >
              {sendingId === c.id ? "Sending..." : "Send now"}
            </button>
          )}
        </div>
      ))}
    </>
  );
}
