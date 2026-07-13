"use client";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Search, Bell, Menu } from "lucide-react";
import { useSession } from "next-auth/react";

type NotificationItem = { id: string; type: string; message: string; readAt: string | null; createdAt: string };

export default function Topbar({ onMenuClick }: { onMenuClick?: () => void }) {
  const { data: session } = useSession();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const initials = session?.user?.name
    ? session.user.name.split(" ").map((n) => n[0]).slice(0, 2).join("").toUpperCase()
    : "?";
  const unreadCount = notifications.filter((n) => !n.readAt).length;

  function handleSearchSubmit(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && query.trim()) {
      router.push(`/app/opportunities?q=${encodeURIComponent(query.trim())}`);
    }
  }

  async function toggleNotifications() {
    const opening = !notifOpen;
    setNotifOpen(opening);
    if (opening) {
      setLoadingNotifs(true);
      try {
        const res = await fetch("/api/notifications");
        if (res.ok) setNotifications(await res.json());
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
      <div className="flex items-center gap-2.5 bg-white border-[1.5px] border-line rounded-xl px-3.5 py-2.5 w-full max-w-[360px]">
        <Search size={16} className="text-ink/50 shrink-0" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleSearchSubmit}
          placeholder="Search opportunities... (press Enter)"
          className="border-none outline-none flex-1 bg-transparent text-sm"
        />
      </div>
      <div className="flex items-center gap-4">
        <div className="relative" ref={panelRef}>
          <button aria-label="Notifications" className="relative" onClick={toggleNotifications}>
            <Bell size={20} className="text-ink" />
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-coral border-2 border-paper" />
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
            alt=""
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
