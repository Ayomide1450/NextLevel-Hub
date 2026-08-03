"use client";
import { useState, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Menu } from "lucide-react";
import AdminSidebar from "./AdminSidebar";
import IncomingCallBanner from "./IncomingCallBanner";
import AdminMessageBanner from "./AdminMessageBanner";
import { playRingTone } from "@/lib/ring-tone";
import type { AdminRole } from "@/lib/admin-roles";

type WaitingConversation = { id: string; userName: string; userEmail: string; createdAt: string };
type LatestMessage = { senderName: string; content: string } | null;

const POLL_INTERVAL_MS = 5000;
const RE_RING_INTERVAL_MS = 15000; // still-unclaimed conversations ring again periodically, not just once on arrival

// Same off-canvas-drawer treatment as AppShellClient, for the admin panel —
// it had the identical `grid-cols-[220px_1fr]`-with-no-mobile-fallback issue.
export default function AdminShellClient({
  role,
  hasProfilePhoto,
  children,
}: {
  role: AdminRole;
  hasProfilePhoto: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [waiting, setWaiting] = useState<WaitingConversation[]>([]);
  const [muted, setMuted] = useState(false);
  const knownIds = useRef<Set<string>>(new Set());
  const lastRingAt = useRef(0);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const [unreadMessages, setUnreadMessages] = useState(0);
  const [latestMessage, setLatestMessage] = useState<LatestMessage>(null);
  const [messagesMuted, setMessagesMuted] = useState(false);
  const [messageBannerDismissed, setMessageBannerDismissed] = useState(false);
  const knownUnreadCount = useRef(0);
  const messagesMutedRef = useRef(messagesMuted);
  messagesMutedRef.current = messagesMuted;

  // Every admin must have a profile photo before using the rest of the
  // panel — redirect anywhere else back to /admin/profile until one is set.
  useEffect(() => {
    if (!hasProfilePhoto && pathname !== "/admin/profile") {
      router.replace("/admin/profile");
    }
  }, [hasProfilePhoto, pathname, router]);

  useEffect(() => {
    async function poll() {
      try {
        const res = await fetch("/api/admin/live-chat");
        if (!res.ok) return;
        const data = await res.json();
        const waitingNow: WaitingConversation[] = (data.conversations ?? []).filter(
          (c: { status: string }) => c.status === "WAITING"
        );
        setWaiting(waitingNow);

        const currentIds = new Set(waitingNow.map((c) => c.id));
        const hasNewArrival = waitingNow.some((c) => !knownIds.current.has(c.id));
        knownIds.current = currentIds;

        if (!mutedRef.current && currentIds.size > 0) {
          const now = Date.now();
          if (hasNewArrival || now - lastRingAt.current > RE_RING_INTERVAL_MS) {
            playRingTone();
            lastRingAt.current = now;
          }
        }
      } catch {
        // non-fatal — the badge/banner just won't update this cycle
      }
    }
    poll();
    const interval = setInterval(poll, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  // Separate poll for the admin team chat's unread count — deliberately a
  // lightweight endpoint (count + latest only) rather than reusing the full
  // message list, since this runs panel-wide on every admin page, not just
  // the team chat page itself.
  useEffect(() => {
    if (!hasProfilePhoto) return; // gated behind the profile-photo requirement above
    async function poll() {
      try {
        const res = await fetch("/api/admin/messages/unread");
        if (!res.ok) return;
        const data = await res.json();
        const count: number = data.count ?? 0;
        setUnreadMessages(count);
        setLatestMessage(data.latest ?? null);

        const onTeamChatPage = window.location.pathname === "/admin/team-chat";
        if (!messagesMutedRef.current && !onTeamChatPage && count > knownUnreadCount.current) {
          playRingTone();
          setMessageBannerDismissed(false);
        }
        knownUnreadCount.current = count;
      } catch {
        // non-fatal — badge just won't update this cycle
      }
    }
    poll();
    const interval = setInterval(poll, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [hasProfilePhoto]);

  return (
    <div className="md:grid md:grid-cols-[220px_1fr] min-h-dvh bg-paper">
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <div
        className={`fixed md:static inset-y-0 left-0 z-50 w-[220px] md:bg-ink transition-transform duration-200 md:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <AdminSidebar role={role} onNavigate={() => setMobileOpen(false)} waitingCount={waiting.length} teamChatUnread={unreadMessages} />
      </div>

      <div className="min-w-0">
        <IncomingCallBanner waiting={waiting} muted={muted} onToggleMute={() => setMuted((m) => !m)} />
        {!messageBannerDismissed && pathname !== "/admin/team-chat" && (
          <AdminMessageBanner
            count={unreadMessages}
            latest={latestMessage}
            muted={messagesMuted}
            onToggleMute={() => setMessagesMuted((m) => !m)}
            onDismiss={() => setMessageBannerDismissed(true)}
          />
        )}
        <button
          onClick={() => setMobileOpen(true)}
          className="md:hidden flex items-center gap-2 px-4 py-3 text-ink font-semibold text-sm border-b border-line"
        >
          <Menu size={18} /> Menu
        </button>
        <main className="p-4 sm:p-9">{children}</main>
      </div>
    </div>
  );
}
