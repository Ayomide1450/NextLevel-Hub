"use client";
import { useState, useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Menu } from "lucide-react";
import AdminSidebar from "./AdminSidebar";
import IncomingCallBanner from "./IncomingCallBanner";
import AdminMessageBanner from "./AdminMessageBanner";
import { playRingTone } from "@/lib/ring-tone";
import type { AdminRole } from "@/lib/admin-roles";

type WaitingConversation = { id: string; userName: string; userEmail: string; createdAt: string };
type ChannelUnread = { channelId: string; channelName: string; isDm: boolean; count: number; latest: { senderName: string; content: string; createdAt: string } | null };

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
  const searchParams = useSearchParams();
  const router = useRouter();
  const activeChannelId = pathname === "/admin/team-chat" ? searchParams.get("channel") : null;
  const isTeamChatPage = pathname === "/admin/team-chat";
  const [mobileOpen, setMobileOpen] = useState(false);
  const [waiting, setWaiting] = useState<WaitingConversation[]>([]);
  const [muted, setMuted] = useState(false);
  const knownIds = useRef<Set<string>>(new Set());
  const lastRingAt = useRef(0);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const [unreadChannels, setUnreadChannels] = useState<ChannelUnread[]>([]);
  const [messagesMuted, setMessagesMuted] = useState(false);
  const [messageBannerDismissed, setMessageBannerDismissed] = useState(false);
  const knownCountByChannel = useRef<Map<string, number>>(new Map());
  const messagesMutedRef = useRef(messagesMuted);
  messagesMutedRef.current = messagesMuted;
  const activeChannelRef = useRef(activeChannelId);
  activeChannelRef.current = activeChannelId;

  const totalUnread = unreadChannels.reduce((sum, c) => sum + c.count, 0);
  const mostRecent = unreadChannels.reduce<ChannelUnread | null>((latest, c) => {
    if (!c.latest) return latest;
    if (!latest || !latest.latest) return c;
    return new Date(c.latest.createdAt) > new Date(latest.latest.createdAt) ? c : latest;
  }, null);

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

  // Panel-wide poll for per-channel/DM unread counts — deliberately a
  // lightweight aggregate endpoint (one query pass, not full message lists)
  // since this runs on every admin page, not just the team chat page.
  // Rings once per channel that crosses from 0→N (or increases) while the
  // admin isn't actively viewing that specific channel right now.
  useEffect(() => {
    if (!hasProfilePhoto) return; // gated behind the profile-photo requirement above
    async function poll() {
      try {
        const res = await fetch("/api/admin/channels/unread");
        if (!res.ok) return;
        const data = await res.json();
        const channels: ChannelUnread[] = data.channels ?? [];
        setUnreadChannels(channels);

        let shouldRing = false;
        for (const c of channels) {
          const previous = knownCountByChannel.current.get(c.channelId) ?? 0;
          const isViewingThisChannel = pathname === "/admin/team-chat" && activeChannelRef.current === c.channelId;
          if (c.count > previous && !isViewingThisChannel) shouldRing = true;
        }
        knownCountByChannel.current = new Map(channels.map((c) => [c.channelId, c.count]));

        if (shouldRing && !messagesMutedRef.current) {
          playRingTone();
          setMessageBannerDismissed(false);
        }
      } catch {
        // non-fatal — badge just won't update this cycle
      }
    }
    poll();
    const interval = setInterval(poll, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [hasProfilePhoto, pathname]);

  return (
    <div className={`md:grid md:grid-cols-[220px_1fr] bg-paper ${isTeamChatPage ? "h-dvh" : "min-h-dvh"}`}>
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
        <AdminSidebar role={role} onNavigate={() => setMobileOpen(false)} waitingCount={waiting.length} teamChatUnread={totalUnread} />
      </div>

      <div className={`min-w-0 ${isTeamChatPage ? "flex flex-col h-dvh overflow-hidden" : ""}`}>
        <IncomingCallBanner waiting={waiting} muted={muted} onToggleMute={() => setMuted((m) => !m)} />
        {!messageBannerDismissed && mostRecent && (
          <AdminMessageBanner
            count={totalUnread}
            latest={mostRecent.latest}
            channelId={mostRecent.channelId}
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
        <main className={`p-4 sm:p-9 ${isTeamChatPage ? "flex-1 min-h-0 flex flex-col overflow-hidden" : ""}`}>{children}</main>
      </div>
    </div>
  );
}
