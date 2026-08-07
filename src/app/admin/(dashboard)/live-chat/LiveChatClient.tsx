"use client";
import { useState, useEffect } from "react";
import { useStickToBottom } from "@/hooks/useStickToBottom";

type Message = { id: string; senderType: string; senderName: string; content: string };
type Conversation = {
  id: string; userName: string; userEmail: string; status: string;
  assignedAdminId: string | null; assignedAdminName?: string | null; transcript: string | null; messages: Message[];
};

const POLL_INTERVAL_MS = 3000;

export default function LiveChatClient() {
  const [tab, setTab] = useState<"live" | "history">("live");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [history, setHistory] = useState<Conversation[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [viewingHistoryId, setViewingHistoryId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const { containerRef, bottomRef, handleScroll, notifyOwnAction, scrollToBottomIfNeeded } = useStickToBottom(activeId);

  useEffect(() => {
    async function poll() {
      const res = await fetch("/api/admin/live-chat");
      if (!res.ok) return;
      const data = await res.json();
      setConversations(data.conversations);
    }
    poll();
    const interval = setInterval(poll, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (tab === "history" && !historyLoaded) {
      fetch("/api/admin/live-chat/history")
        .then((res) => (res.ok ? res.json() : Promise.reject()))
        .then((data) => {
          setHistory(data.conversations);
          setHistoryLoaded(true);
        })
        .catch(() => {});
    }
  }, [tab, historyLoaded]);

  useEffect(() => {
    scrollToBottomIfNeeded();
  }, [conversations, scrollToBottomIfNeeded]);

  async function handleJoin(id: string) {
    const res = await fetch(`/api/admin/live-chat/${id}/join`, { method: "POST" });
    if (res.ok) setActiveId(id);
    else alert((await res.json().catch(() => ({}))).error || "Couldn't join this conversation — please try again.");
  }

  async function handleSend() {
    if (!input.trim() || !activeId) return;
    const content = input.trim();
    setInput("");
    notifyOwnAction();
    await fetch(`/api/admin/live-chat/${activeId}/message`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
  }

  async function handleClose(id: string) {
    await fetch(`/api/admin/live-chat/${id}/close`, { method: "POST" });
    if (activeId === id) setActiveId(null);
  }

  const waiting = conversations.filter((c) => c.status === "WAITING");
  const active = conversations.filter((c) => c.status === "ACTIVE");
  const activeConversation = conversations.find((c) => c.id === activeId);
  const historyConversation = history.find((c) => c.id === viewingHistoryId);

  if (historyConversation) {
    return (
      <div className="bg-white border border-line rounded-2xl overflow-hidden h-[500px] flex flex-col">
        <div className="bg-ink text-white px-4 py-3 flex justify-between items-center">
          <div>
            <div className="text-sm font-semibold">{historyConversation.userName}</div>
            <div className="text-xs text-white/50">{historyConversation.userEmail} · handled by {historyConversation.assignedAdminName || "—"}</div>
          </div>
          <button onClick={() => setViewingHistoryId(null)} className="text-xs text-white/70">← Back</button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {historyConversation.messages.map((m) => (
            <div key={m.id} className={`text-sm rounded-xl px-3.5 py-2.5 max-w-[75%] ${m.senderType === "ADMIN" ? "bg-ink text-white ml-auto" : "bg-muted text-ink"}`}>
              {m.content}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (activeConversation) {
    return (
      <div className="bg-white border border-line rounded-2xl overflow-hidden h-[500px] flex flex-col">
        <div className="bg-ink text-white px-4 py-3 flex justify-between items-center">
          <div>
            <div className="text-sm font-semibold">{activeConversation.userName}</div>
            <div className="text-xs text-white/50">{activeConversation.userEmail}</div>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setActiveId(null)} className="text-xs text-white/70">← Back</button>
            <button onClick={() => handleClose(activeConversation.id)} className="text-xs bg-coral/80 px-2.5 py-1 rounded-md">Close</button>
          </div>
        </div>
        {activeConversation.transcript && (
          <details className="bg-muted px-4 py-2 text-[11px] text-ink/50">
            <summary className="cursor-pointer font-semibold text-ink/65">AI chat so far (click to expand)</summary>
            <div className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap">{activeConversation.transcript}</div>
          </details>
        )}
        <div ref={containerRef} onScroll={handleScroll} className="flex-1 overflow-y-auto p-4 space-y-3">
          {activeConversation.messages.map((m) => (
            <div key={m.id} className={`text-sm rounded-xl px-3.5 py-2.5 max-w-[75%] ${m.senderType === "ADMIN" ? "bg-ink text-white ml-auto" : "bg-muted text-ink"}`}>
              {m.content}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
        <div className="border-t border-line p-3 flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSend()}
            placeholder="Reply..."
            className="flex-1 border border-line-2 rounded-lg px-3 py-2 text-sm"
          />
          <button onClick={handleSend} className="bg-gold text-ink text-sm font-semibold px-4 rounded-lg">Send</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex gap-2 border-b border-line">
        <button onClick={() => setTab("live")} className={`text-sm font-semibold px-3 py-2 border-b-2 ${tab === "live" ? "border-ink text-ink" : "border-transparent text-ink/40"}`}>Live</button>
        <button onClick={() => setTab("history")} className={`text-sm font-semibold px-3 py-2 border-b-2 ${tab === "history" ? "border-ink text-ink" : "border-transparent text-ink/40"}`}>History</button>
      </div>

      {tab === "history" ? (
        <div>
          <h3 className="text-sm font-semibold text-ink mb-3">Past conversations ({history.length})</h3>
          {historyLoaded && history.length === 0 && <p className="text-xs text-ink/40">No closed conversations yet.</p>}
          <div className="space-y-2">
            {history.map((c) => (
              <button key={c.id} onClick={() => setViewingHistoryId(c.id)} className="w-full text-left bg-white border border-line rounded-2xl p-5 hover:border-ink/30">
                <div className="text-sm font-semibold text-ink">{c.userName}</div>
                <div className="text-xs text-ink/50">{c.userEmail} · handled by {c.assignedAdminName || "—"} · {c.messages.length} message{c.messages.length === 1 ? "" : "s"}</div>
              </button>
            ))}
          </div>
        </div>
      ) : (
      <div>
        <h3 className="text-sm font-semibold text-ink mb-3">Waiting ({waiting.length})</h3>
        {waiting.length === 0 && <p className="text-xs text-ink/40">No one&apos;s waiting right now.</p>}
        <div className="space-y-2">
          {waiting.map((c) => (
            <div key={c.id} className="bg-white border border-line rounded-2xl p-5 flex justify-between items-center">
              <div>
                <div className="text-sm font-semibold text-ink">{c.userName}</div>
                <div className="text-xs text-ink/50">{c.userEmail}</div>
              </div>
              <button onClick={() => handleJoin(c.id)} className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg">Join</button>
            </div>
          ))}
        </div>
      </div>
      )}
      {tab === "live" && (
      <div>
        <h3 className="text-sm font-semibold text-ink mb-3">Your active chats ({active.length})</h3>
        <div className="space-y-2">
          {active.map((c) => (
            <button key={c.id} onClick={() => setActiveId(c.id)} className="w-full text-left bg-white border border-line rounded-2xl p-5 hover:border-ink/30">
              <div className="text-sm font-semibold text-ink">{c.userName}</div>
              <div className="text-xs text-ink/50">{c.messages.length} message{c.messages.length === 1 ? "" : "s"}</div>
            </button>
          ))}
        </div>
      </div>
      )}
    </div>
  );
}
