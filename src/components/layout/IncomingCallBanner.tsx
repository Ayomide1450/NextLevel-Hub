"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PhoneIncoming, X, BellOff } from "lucide-react";

type WaitingConversation = { id: string; userName: string; userEmail: string; createdAt: string };

export default function IncomingCallBanner({
  waiting,
  muted,
  onToggleMute,
}: {
  waiting: WaitingConversation[];
  muted: boolean;
  onToggleMute: () => void;
}) {
  const router = useRouter();
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [joining, setJoining] = useState(false);

  const visible = waiting.filter((c) => !dismissedIds.has(c.id));
  if (visible.length === 0) return null;

  const [current, ...rest] = visible;

  async function handleJoin() {
    setJoining(true);
    try {
      const res = await fetch(`/api/admin/live-chat/${current.id}/join`, { method: "POST" });
      // A 409 here just means another admin beat us to it — either way the
      // right next step is the same: go to the live chat page and let it
      // show current state, rather than blocking navigation on this result.
      void res;
    } finally {
      setJoining(false);
      router.push("/admin/live-chat");
    }
  }

  function handleDismiss() {
    setDismissedIds((prev) => new Set(prev).add(current.id));
  }

  return (
    <div className="sticky top-0 z-30 bg-gold text-ink px-4 sm:px-6 py-3 flex items-center gap-3 shadow-md">
      <PhoneIncoming size={20} className="shrink-0 animate-pulse2" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold truncate">
          {current.userName || "A visitor"} is waiting for live support
          {rest.length > 0 && <span className="font-normal text-ink/70"> · +{rest.length} more waiting</span>}
        </p>
      </div>
      <button
        onClick={handleJoin}
        disabled={joining}
        className="bg-ink text-white text-xs font-semibold px-4 py-2 rounded-lg disabled:opacity-60 shrink-0"
      >
        {joining ? "Joining..." : "Join chat"}
      </button>
      <button
        onClick={onToggleMute}
        aria-label={muted ? "Unmute ring" : "Mute ring"}
        title={muted ? "Unmute ring" : "Mute ring"}
        className="text-ink/60 hover:text-ink shrink-0"
      >
        <BellOff size={16} />
      </button>
      <button onClick={handleDismiss} aria-label="Dismiss" title="Dismiss" className="text-ink/60 hover:text-ink shrink-0">
        <X size={16} />
      </button>
    </div>
  );
}
