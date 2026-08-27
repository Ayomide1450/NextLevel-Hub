"use client";
import { useState, useEffect, useCallback } from "react";
import { Send } from "lucide-react";
import { useStickToBottom } from "@/hooks/useStickToBottom";
import { usePolling } from "@/hooks/usePolling";

type Message = { id: string; senderType: string; senderName: string; content: string; createdAt: string };

export default function ApplicationMessageThread({ applicationId, myRole }: { applicationId: string; myRole: "RECRUITER" | "CANDIDATE" }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const { containerRef, bottomRef, handleScroll, notifyOwnAction, scrollToBottomIfNeeded } = useStickToBottom(applicationId);

  const poll = useCallback(async () => {
    const res = await fetch(`/api/applications/${applicationId}/messages`);
    if (res.ok) setMessages((await res.json()).messages);
  }, [applicationId]);

  useEffect(() => {
    poll();
  }, [poll]);

  usePolling(poll, 4000);

  useEffect(() => {
    scrollToBottomIfNeeded();
  }, [messages, scrollToBottomIfNeeded]);

  async function send() {
    if (!input.trim()) return;
    setSending(true);
    setSendError("");
    try {
      const res = await fetch(`/api/applications/${applicationId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: input }),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      notifyOwnAction();
      setMessages((m) => [...m, data.message]);
      setInput("");
    } catch {
      setSendError("Couldn't send — check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="bg-muted/40 border border-line rounded-2xl overflow-hidden flex flex-col h-[340px]">
      <div ref={containerRef} onScroll={handleScroll} className="flex-1 overflow-y-auto p-4 space-y-2.5">
        {messages.length === 0 && (
          <p className="text-xs text-ink/40 text-center pt-8">No messages yet — say hello.</p>
        )}
        {messages.map((m) => {
          const isMine = m.senderType === myRole;
          return (
            <div key={m.id} className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[80%] rounded-xl px-3.5 py-2 text-sm ${isMine ? "bg-ink text-white" : "bg-white border border-line text-ink"}`}>
                {!isMine && <div className="text-[10px] font-semibold text-ink/40 mb-0.5">{m.senderName}</div>}
                {m.content}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>
      {sendError && <p role="alert" aria-live="polite" className="text-coral text-[11px] px-3 pt-2 bg-white">{sendError}</p>}
      <div className="flex items-center gap-2 p-3 border-t border-line bg-white">
        <input
          aria-label="Write a message"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Write a message..."
          className="flex-1 border border-line-2 rounded-lg px-3 py-2 text-sm outline-none focus:border-ink/30"
        />
        <button onClick={send} disabled={sending || !input.trim()} aria-label="Send message" className="w-9 h-9 rounded-lg bg-ink text-white flex items-center justify-center disabled:opacity-40 flex-shrink-0">
          <Send size={14} />
        </button>
      </div>
    </div>
  );
}
