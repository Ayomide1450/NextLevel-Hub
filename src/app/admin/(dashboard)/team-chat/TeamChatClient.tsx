"use client";
import { useState, useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import { Send } from "lucide-react";

type Message = { id: string; senderId: string; senderName: string; senderRole: string; content: string; createdAt: string };

const POLL_INTERVAL_MS = 3000;

const ROLE_LABEL: Record<string, string> = {
  STAFF: "Staff",
  MANAGER: "Manager",
  MASTER: "Master Admin",
  WEB_MASTER: "Web Master",
};

export default function TeamChatClient() {
  const { data: session } = useSession();
  const selfId = session?.user?.id;
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    async function poll() {
      const res = await fetch("/api/admin/messages");
      if (!res.ok) return;
      const data = await res.json();
      setMessages(data.messages ?? []);
    }
    poll();
    const interval = setInterval(poll, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  // Marks the channel read whenever this page is open — the polling loop
  // above keeps refreshing messages, so re-marking on every message-count
  // change is enough to keep the unread badge/ring from firing for messages
  // the admin is actively looking at.
  useEffect(() => {
    fetch("/api/admin/messages/read", { method: "POST" }).catch(() => {});
  }, [messages.length]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function handleSend() {
    const content = input.trim();
    if (!content || sending) return;
    setInput("");
    setSending(true);
    try {
      const res = await fetch("/api/admin/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      if (res.ok) {
        const data = await res.json();
        setMessages((prev) => [...prev, data.message]);
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="bg-white border border-line rounded-2xl overflow-hidden h-[600px] flex flex-col">
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.length === 0 && <p className="text-xs text-ink/40">No messages yet — say hello to the team.</p>}
        {messages.map((m) => {
          const own = m.senderId === selfId;
          return (
            <div key={m.id} className={`max-w-[75%] ${own ? "ml-auto" : ""}`}>
              {!own && (
                <div className="text-[11px] text-ink/50 font-semibold mb-0.5">
                  {m.senderName} <span className="font-normal text-ink/35">· {ROLE_LABEL[m.senderRole] ?? m.senderRole}</span>
                </div>
              )}
              <div className={`text-sm rounded-xl px-3.5 py-2.5 whitespace-pre-wrap ${own ? "bg-ink text-white" : "bg-muted text-ink"}`}>
                {m.content}
              </div>
              <div className={`text-[10px] text-ink/35 mt-0.5 ${own ? "text-right" : ""}`}>
                {new Date(m.createdAt).toLocaleString([], { hour: "2-digit", minute: "2-digit", month: "short", day: "numeric" })}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>
      <div className="border-t border-line p-3 flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSend()}
          placeholder="Message the team..."
          className="flex-1 border border-line-2 rounded-lg px-3 py-2 text-sm"
        />
        <button
          onClick={handleSend}
          disabled={sending || !input.trim()}
          className="bg-gold text-ink rounded-lg px-4 disabled:opacity-60 flex items-center gap-1.5 text-sm font-semibold"
        >
          <Send size={15} /> Send
        </button>
      </div>
    </div>
  );
}
