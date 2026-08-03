"use client";
import { useRouter } from "next/navigation";
import { MessageSquareText, X, BellOff } from "lucide-react";

export default function AdminMessageBanner({
  count,
  latest,
  channelId,
  muted,
  onToggleMute,
  onDismiss,
}: {
  count: number;
  latest: { senderName: string; content: string } | null;
  channelId?: string;
  muted: boolean;
  onToggleMute: () => void;
  onDismiss: () => void;
}) {
  const router = useRouter();
  if (count === 0) return null;

  return (
    <div className="sticky top-0 z-30 bg-teal text-white px-4 sm:px-6 py-3 flex items-center gap-3 shadow-md">
      <MessageSquareText size={20} className="shrink-0 animate-pulse2" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold truncate">
          {count === 1 ? "New team message" : `${count} new team messages`}
          {latest && <span className="font-normal text-white/80"> — {latest.senderName}: {latest.content}</span>}
        </p>
      </div>
      <button
        onClick={() => router.push(channelId ? `/admin/team-chat?channel=${channelId}` : "/admin/team-chat")}
        className="bg-white text-teal text-xs font-semibold px-4 py-2 rounded-lg shrink-0"
      >
        View
      </button>
      <button
        onClick={onToggleMute}
        aria-label={muted ? "Unmute ring" : "Mute ring"}
        title={muted ? "Unmute ring" : "Mute ring"}
        className="text-white/70 hover:text-white shrink-0"
      >
        <BellOff size={16} />
      </button>
      <button onClick={onDismiss} aria-label="Dismiss" title="Dismiss" className="text-white/70 hover:text-white shrink-0">
        <X size={16} />
      </button>
    </div>
  );
}
