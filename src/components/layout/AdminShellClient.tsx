"use client";
import { useState, useEffect, useRef } from "react";
import { Menu } from "lucide-react";
import AdminSidebar from "./AdminSidebar";
import IncomingCallBanner from "./IncomingCallBanner";
import { playRingTone } from "@/lib/ring-tone";
import type { AdminRole } from "@/lib/admin-roles";

type WaitingConversation = { id: string; userName: string; userEmail: string; createdAt: string };

const POLL_INTERVAL_MS = 5000;
const RE_RING_INTERVAL_MS = 15000; // still-unclaimed conversations ring again periodically, not just once on arrival

// Same off-canvas-drawer treatment as AppShellClient, for the admin panel —
// it had the identical `grid-cols-[220px_1fr]`-with-no-mobile-fallback issue.
export default function AdminShellClient({ role, children }: { role: AdminRole; children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [waiting, setWaiting] = useState<WaitingConversation[]>([]);
  const [muted, setMuted] = useState(false);
  const knownIds = useRef<Set<string>>(new Set());
  const lastRingAt = useRef(0);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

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
        <AdminSidebar role={role} onNavigate={() => setMobileOpen(false)} waitingCount={waiting.length} />
      </div>

      <div className="min-w-0">
        <IncomingCallBanner waiting={waiting} muted={muted} onToggleMute={() => setMuted((m) => !m)} />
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
