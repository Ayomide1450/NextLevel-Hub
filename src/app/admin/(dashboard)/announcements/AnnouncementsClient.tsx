"use client";
import { useState, useEffect } from "react";
import { formatDateTime } from "@/lib/format";

type Notification = { id: string; message: string; createdAt: string };

export default function AnnouncementsClient() {
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sentCount, setSentCount] = useState<number | null>(null);
  const [pendingApproval, setPendingApproval] = useState(false);
  const [error, setError] = useState("");
  const [recent, setRecent] = useState<Notification[]>([]);

  useEffect(() => {
    fetch("/api/admin/announcements")
      .then((res) => (res.ok ? res.json() : { recent: [] }))
      .then((data) => setRecent(data.recent ?? []));
  }, [sentCount]);

  async function handleSend() {
    if (!message.trim()) return;
    setSending(true);
    setSentCount(null);
    setPendingApproval(false);
    setError("");
    const res = await fetch("/api/admin/announcements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
    });
    const data = await res.json().catch(() => ({}));
    setSending(false);
    if (!res.ok) {
      setError(data.error || "Couldn't send this announcement — please try again.");
      return;
    }
    if (data.requested) {
      setPendingApproval(true);
    } else {
      setSentCount(data.sentTo);
    }
    setMessage("");
  }

  return (
    <>
      <div className="bg-white border border-line rounded-2xl p-6 mb-8">
        <textarea
          aria-label="Announcement text"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Announcement text..."
          rows={3}
          className="w-full border border-line-2 rounded-lg px-3 py-2.5 text-sm mb-4"
        />
        {sentCount !== null && (
          <p className="text-teal text-sm mb-3">Sent to {sentCount} users.</p>
        )}
        {pendingApproval && (
          <p className="text-gold-deep text-sm mb-3">Sent for Master approval — this hasn&apos;t gone out yet.</p>
        )}
        {error && (
          <p role="alert" aria-live="polite" className="text-coral text-sm mb-3">{error}</p>
        )}
        <button
          onClick={handleSend}
          disabled={sending || !message.trim()}
          className="bg-ink text-white rounded-lg py-2.5 px-5 text-sm font-semibold disabled:opacity-60"
        >
          {sending ? "Sending..." : "Broadcast to all users"}
        </button>
      </div>

      <h3 className="font-mono text-[11px] uppercase tracking-wide text-ink/50 mb-2.5">Recent</h3>
      {recent.length === 0 && <p className="text-sm text-ink/40">No announcements sent yet.</p>}
      {recent.map((n) => (
        <div key={n.id} className="text-sm text-ink border-b border-line/50 py-2.5">
          {n.message}
          <div className="text-ink/40 text-xs mt-1">{formatDateTime(n.createdAt)}</div>
        </div>
      ))}
    </>
  );
}
