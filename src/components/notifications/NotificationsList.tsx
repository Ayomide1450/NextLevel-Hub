"use client";
import { useState, useEffect } from "react";
import { Bell } from "lucide-react";

type NotificationItem = { id: string; type: string; message: string; readAt: string | null; createdAt: string };

// Shared between /app/notifications (customer) and /recruiter/notifications
// — same Notification model and /api/notifications route serve both, since
// a recruiter account is a User row too. Kept as one component rather than
// two copies because customer accounts can't reach /recruiter/* and
// recruiter accounts are middleware-blocked from /app/* (see
// src/middleware.ts's RECRUITER redirect), so each surface needs its own
// route file even though the UI itself is identical.
export default function NotificationsList() {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [marking, setMarking] = useState(false);

  useEffect(() => {
    fetch("/api/notifications")
      .then((res) => {
        if (!res.ok) throw new Error();
        return res.json();
      })
      .then(setNotifications)
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, []);

  async function markAllRead() {
    setMarking(true);
    try {
      const res = await fetch("/api/notifications", { method: "PATCH" });
      if (res.ok) {
        setNotifications((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: new Date().toISOString() })));
      }
    } finally {
      setMarking(false);
    }
  }

  const hasUnread = notifications.some((n) => !n.readAt);

  return (
    <div className="max-w-[640px]">
      <div className="flex justify-between items-center mb-6">
        <h2 className="font-display text-2xl text-ink font-semibold">Notifications</h2>
        <button
          onClick={markAllRead}
          disabled={!hasUnread || marking}
          className="font-mono text-xs text-teal font-semibold disabled:opacity-40"
        >
          Mark all read
        </button>
      </div>
      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        {loading ? (
          <div className="px-5 py-10 text-center text-sm text-ink/40">Loading...</div>
        ) : loadError ? (
          <div role="alert" className="px-5 py-10 text-center text-sm text-coral">Couldn&apos;t load your notifications — check your connection and try again.</div>
        ) : notifications.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-ink/40">You&apos;re all caught up — nothing here yet.</div>
        ) : (
          notifications.map((n, i) => (
            <div key={n.id} className={`flex gap-3.5 px-5 py-4 ${i < notifications.length - 1 ? "border-b border-line" : ""} ${!n.readAt ? "bg-gold/5" : ""}`}>
              <span className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                <Bell size={16} className="text-ink" />
              </span>
              <div className="flex-1">
                <div className="text-sm font-medium text-ink">{n.message}</div>
                <div className="text-xs text-ink/50 font-mono mt-1">{new Date(n.createdAt).toLocaleString()}</div>
              </div>
              {!n.readAt && <span className="w-2 h-2 rounded-full bg-coral flex-shrink-0 mt-1.5" />}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
