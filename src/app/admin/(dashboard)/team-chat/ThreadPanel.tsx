"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { useSession } from "next-auth/react";
import { X, Send } from "lucide-react";
import type { ChannelMessage } from "./types";
import { ROLE_LABEL } from "./types";
import { ROLE_DOT } from "@/lib/admin-roles";

const POLL_INTERVAL_MS = 3000;

export default function ThreadPanel({
  channelId,
  messageId,
  onClose,
}: {
  channelId: string;
  messageId: string;
  onClose: () => void;
}) {
  const { data: session } = useSession();
  const selfId = session?.user?.id;
  const [parent, setParent] = useState<ChannelMessage | null>(null);
  const [replies, setReplies] = useState<ChannelMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  // Same stale-response guard as ChannelView — a slow in-flight fetch for a
  // previous thread shouldn't be able to clobber a newly-opened one.
  const activeMessageIdRef = useRef(messageId);
  activeMessageIdRef.current = messageId;

  const load = useCallback(async () => {
    const requestedMessageId = messageId;
    const res = await fetch(`/api/admin/channels/${channelId}/messages/${requestedMessageId}/replies`);
    if (!res.ok || activeMessageIdRef.current !== requestedMessageId) return;
    const data = await res.json();
    if (activeMessageIdRef.current !== requestedMessageId) return;
    setParent(data.parent);
    setReplies(data.replies ?? []);
  }, [channelId, messageId]);

  useEffect(() => {
    load();
    const interval = setInterval(load, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [load]);

  async function handleSend() {
    const content = input.trim();
    if (!content || sending) return;
    setInput("");
    setSending(true);
    try {
      const res = await fetch(`/api/admin/channels/${channelId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, parentMessageId: messageId }),
      });
      if (res.ok) load();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-sm bg-white border-l border-line shadow-xl z-40 flex flex-col">
      <div className="border-b border-line px-4 py-3 flex items-center justify-between shrink-0">
        <h4 className="font-semibold text-sm text-ink">Thread</h4>
        <button onClick={onClose} className="text-ink/50 hover:text-ink">
          <X size={18} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {parent && (
          <div className="pb-3 border-b border-line">
            <div className="flex items-center gap-1.5 text-[11px] text-ink/50 font-semibold mb-1">
              {parent.senderName}
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${ROLE_DOT[parent.senderRole] ?? "bg-ink/30"}`} />
              <span className="font-normal text-ink/35">{ROLE_LABEL[parent.senderRole] ?? parent.senderRole}</span>
            </div>
            <div className="text-sm bg-muted text-ink rounded-xl px-3.5 py-2.5 whitespace-pre-wrap">{parent.content}</div>
          </div>
        )}
        {replies.map((r) => {
          const own = r.senderId === selfId;
          return (
            <div key={r.id} className={`max-w-[75%] ${own ? "ml-auto" : ""}`}>
              {!own && (
                <div className="flex items-center gap-1.5 text-[11px] text-ink/50 font-semibold mb-1">
                  {r.senderName}
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${ROLE_DOT[r.senderRole] ?? "bg-ink/30"}`} />
                  <span className="font-normal text-ink/35">{ROLE_LABEL[r.senderRole] ?? r.senderRole}</span>
                </div>
              )}
              <div className={`text-sm rounded-xl px-3 py-2 whitespace-pre-wrap ${own ? "bg-ink text-white" : "bg-muted text-ink"}`}>
                {r.deletedAt ? <span className="italic text-ink/35">Message deleted</span> : r.content}
              </div>
              <div className={`text-[10px] text-ink/35 mt-0.5 ${own ? "text-right" : ""}`}>
                {new Date(r.createdAt).toLocaleString([], { hour: "2-digit", minute: "2-digit", month: "short", day: "numeric" })}
              </div>
            </div>
          );
        })}
        {replies.length === 0 && <p className="text-xs text-ink/40">No replies yet.</p>}
      </div>
      <div className="border-t border-line p-3 flex gap-2 shrink-0">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSend()}
          placeholder="Reply in thread..."
          className="flex-1 border border-line-2 rounded-lg px-3 py-2 text-sm"
        />
        <button
          onClick={handleSend}
          disabled={sending || !input.trim()}
          className="bg-gold text-ink rounded-lg px-3 disabled:opacity-60 flex items-center"
        >
          <Send size={15} />
        </button>
      </div>
    </div>
  );
}
