"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { Bell, Menu } from "lucide-react";
import { useSession } from "next-auth/react";
import { playRingTone } from "@/lib/ring-tone";

type NotificationItem = { id: string; type: string; message: string; readAt: string | null; createdAt: string };

// Same panel-wide polling pattern as AdminShellClient's unread-channels poll
// (see that file) — the bell used to only fetch when clicked open, so a new
// message never showed up until the user happened to reopen the panel
// themselves. 20s is deliberately slower than the admin panel's 5s: this
// runs on every customer page (not just one chat surface) and customer
// notifications (status changes, offers) are rarely as time-sensitive as an
// admin's live-chat queue.
const POLL_INTERVAL_MS = 20_000;

export default function Topbar({ onMenuClick }: { onMenuClick?: () => void }) {
  const { data: session } = useSession();
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const knownIds = useRef<Set<string>>(new Set());
  const isFirstPoll = useRef(true);

  const initials = session?.user?.name
    ? session.user.name.split(" ").map((n) => n[0]).slice(0, 2).join("").toUpperCase()
    : "?";
  const unreadCount = notifications.filter((n) => !n.readAt).length;

  const poll = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications");
      if (!res.ok) return;
      const data: NotificationItem[] = await res.json();
      const currentIds = new Set(data.map((n) => n.id));
      // Skip the ring on the very first load — everything is "new" to a
      // fresh knownIds set, which would ring on every page navigation.
      const hasNewArrival = !isFirstPoll.current && data.some((n) => !knownIds.current.has(n.id) && !n.readAt);
      knownIds.current = currentIds;
      isFirstPoll.current = false;
      setNotifications(data);
      if (hasNewArrival) playRingTone();
    } catch {
      // non-fatal — the badge just won't update this cycle
    }
  }, []);

  useEffect(() => {
    poll();
    const interval = setInterval(poll, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [poll]);

  async function toggleNotifications() {
    const opening = !notifOpen;
    setNotifOpen(opening);
    if (opening) {
      setLoadingNotifs(true);
      try {
        await poll();
        // Viewing the panel is the "read" signal — mirrors every other
        // notification surface in the app (Team Chat's lastReadAt cursor,
        // etc.). Marked optimistically on the client too so the badge
        // clears immediately instead of waiting on the next poll tick.
        // PATCH is a no-op (updateMany matching zero rows) when nothing was
        // actually unread, so it's safe to call unconditionally rather than
        // reading `notifications` here, which would be a stale closure from
        // before the `await poll()` above updated it.
        setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })));
        fetch("/api/notifications", { method: "PATCH" }).catch(() => {});
      } finally {
        setLoadingNotifs(false);
      }
    }
  }

  // Close the panel on an outside click.
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setNotifOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  return (
    <header className="flex items-center justify-between gap-3 px-4 sm:px-9 py-4 sm:py-6">
      <button onClick={onMenuClick} aria-label="Open menu" className="md:hidden shrink-0">
        <Menu size={22} className="text-ink" />
      </button>
      <div className="flex-1" />
      <div className="flex items-center gap-4">
        <div className="relative" ref={panelRef}>
          <button aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"} className="relative" onClick={toggleNotifications}>
            <Bell size={20} className="text-ink" />
            {unreadCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-[3px] rounded-full bg-coral border-2 border-paper text-white text-[9px] font-bold leading-none flex items-center justify-center">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>
          {notifOpen && (
            <div className="absolute right-0 top-8 w-80 bg-white border border-line rounded-xl shadow-lg z-50 max-h-96 overflow-y-auto">
              <div className="px-4 py-3 border-b border-line font-semibold text-sm text-ink">Notifications</div>
              {loadingNotifs && <div className="px-4 py-6 text-center text-xs text-ink/40">Loading...</div>}
              {!loadingNotifs && notifications.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-ink/40">You&apos;re all caught up.</div>
              )}
              {notifications.map((n) => (
                <div key={n.id} className={`px-4 py-3 text-sm border-b border-line/50 ${!n.readAt ? "bg-gold/10" : ""}`}>
                  <p className="text-ink">{n.message}</p>
                  <p className="text-xs text-ink/40 mt-1">{new Date(n.createdAt).toLocaleString()}</p>
                </div>
              ))}
            </div>
          )}
        </div>
        {session?.user?.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- external Supabase Storage URL, not a local asset
          <img
            src={session.user.image}
            alt="Your profile photo"
            className="w-9 h-9 rounded-full object-cover border border-line"
          />
        ) : (
          <div className="w-9 h-9 rounded-full bg-gold flex items-center justify-center font-display font-bold text-[13px] text-ink">
            {initials}
          </div>
        )}
      </div>
    </header>
  );
}
