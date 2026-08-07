"use client";
import { useState, useRef, useEffect } from "react";
import { useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import { MessageCircleQuestion, X, Send, UserRound } from "lucide-react";
import { renderSimpleMarkdown } from "@/lib/simple-markdown";
import { useStickToBottom } from "@/hooks/useStickToBottom";

type Turn = { role: "user" | "assistant"; content: string };
type LiveMessage = { id: string; senderType: string; senderName: string; content: string };

// How long to wait for an admin to claim the conversation before falling
// back to "we'll reach out via email" — matches the behavior described:
// try live chat first, fall back gracefully if no one's available.
const WAIT_TIMEOUT_MS = 2 * 60 * 1000;
const POLL_INTERVAL_MS = 3000;

export default function HelpWidget() {
  const { data: session } = useSession();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([
    { role: "assistant", content: "Hi! I can help with common questions about using NextLevel Hub — ask away." },
  ]);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<"ai" | "collecting-info" | "waiting" | "live" | "escalated" | "ended">("ai");
  const [nameInput, setNameInput] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [liveMessages, setLiveMessages] = useState<LiveMessage[]>([]);
  const [agentName, setAgentName] = useState<string | null>(null);
  const [liveInput, setLiveInput] = useState("");
  const { containerRef, bottomRef, handleScroll, notifyOwnAction, scrollToBottomIfNeeded } = useStickToBottom(open);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const waitStartRef = useRef<number>(0);

  useEffect(() => {
    scrollToBottomIfNeeded();
  }, [turns, liveMessages, scrollToBottomIfNeeded]);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  async function handleSend() {
    const message = input.trim();
    if (!message || loading) return;
    setInput("");
    const nextTurns: Turn[] = [...turns, { role: "user", content: message }];
    notifyOwnAction();
    setTurns(nextTurns);
    setLoading(true);
    try {
      const res = await fetch("/api/help", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history: nextTurns.slice(0, -1) }),
      });
      const data = await res.json();
      setTurns((prev) => [...prev, { role: "assistant", content: data.reply || data.error || "Something went wrong." }]);
    } catch {
      setTurns((prev) => [...prev, { role: "assistant", content: "Network error — please try again." }]);
    } finally {
      setLoading(false);
    }
  }

  function startPolling(id: string) {
    waitStartRef.current = Date.now();
    pollRef.current = setInterval(async () => {
      const res = await fetch(`/api/support/live-chat/${id}`);
      if (!res.ok) return;
      const data = await res.json();
      setLiveMessages(data.messages);
      if (data.status === "ACTIVE") {
        setAgentName(data.assignedAdminName);
        setMode("live");
      } else if (data.status === "CLOSED") {
        if (pollRef.current) clearInterval(pollRef.current);
        // Only distinguish here if we actually reached a live conversation —
        // if it was closed before ever going ACTIVE that's still a timeout-style
        // case, but in practice CLOSED only happens after ACTIVE in this flow.
        setMode("ended");
      } else if (Date.now() - waitStartRef.current > WAIT_TIMEOUT_MS) {
        // No admin available within the wait window — fall back gracefully.
        if (pollRef.current) clearInterval(pollRef.current);
        await fetch("/api/support/escalate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transcript: turns }),
        }).catch(() => {});
        setMode("escalated");
      }
    }, POLL_INTERVAL_MS);
  }

  async function handleRequestAgent() {
    const name = session?.user?.name || nameInput;
    const email = session?.user?.email || emailInput;
    if (!name || !email) {
      setMode("collecting-info");
      return;
    }
    setMode("waiting");
    const transcript = turns.map((t) => `${t.role === "user" ? "User" : "Assistant"}: ${t.content}`).join("\n");
    const res = await fetch("/api/support/live-chat/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userName: name, userEmail: email, transcript }),
    });
    const data = await res.json();
    if (data.conversationId) {
      setConversationId(data.conversationId);
      startPolling(data.conversationId);
    }
  }

  async function handleSendLive() {
    const content = liveInput.trim();
    if (!content || !conversationId) return;
    setLiveInput("");
    notifyOwnAction();
    setLiveMessages((prev) => [...prev, { id: `local-${Date.now()}`, senderType: "USER", senderName: "You", content }]);
    await fetch(`/api/support/live-chat/${conversationId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
  }

  // Customer-facing help chat only — admins get the internal Team Chat
  // instead (see /admin/team-chat), so this widget shouldn't float over the
  // admin panel at all, even though the root layout renders it globally.
  if (pathname?.startsWith("/admin")) return null;

  return (
    <div className="fixed bottom-6 right-6 z-50">
      {open && (
        <div className="w-80 h-[420px] bg-white border border-line rounded-2xl shadow-xl flex flex-col mb-3 overflow-hidden">
          <div className="bg-ink text-white px-4 py-3 flex items-center justify-between">
            <span className="text-sm font-semibold">
              {mode === "live" && agentName ? agentName : "Help Assistant"}
            </span>
            <button onClick={() => setOpen(false)} aria-label="Close">
              <X size={16} />
            </button>
          </div>

          {mode !== "live" && (
            <div ref={containerRef} onScroll={handleScroll} className="flex-1 overflow-y-auto p-4 space-y-3">
              {turns.map((t, i) => (
                t.role === "assistant" ? (
                  <div
                    key={i}
                    className="text-sm rounded-xl px-3.5 py-2.5 max-w-[85%] bg-muted text-ink [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_p]:mb-2 last:[&_p]:mb-0"
                    dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(t.content) }}
                  />
                ) : (
                  <div key={i} className="text-sm rounded-xl px-3.5 py-2.5 max-w-[85%] bg-ink text-white ml-auto">
                    {t.content}
                  </div>
                )
              ))}
              {loading && <div className="text-xs text-ink/40">Typing...</div>}

              {mode === "collecting-info" && (
                <div className="bg-muted rounded-xl p-3 space-y-2">
                  <input value={nameInput} onChange={(e) => setNameInput(e.target.value)} placeholder="Your name" className="w-full border border-line-2 rounded-lg px-2.5 py-1.5 text-xs" />
                  <input value={emailInput} onChange={(e) => setEmailInput(e.target.value)} placeholder="Your email" className="w-full border border-line-2 rounded-lg px-2.5 py-1.5 text-xs" />
                  <button onClick={handleRequestAgent} className="w-full bg-ink text-white text-xs font-semibold py-2 rounded-lg">Connect to an agent</button>
                </div>
              )}
              {mode === "waiting" && (
                <div className="text-xs text-ink/50 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-gold animate-pulse" /> Connecting you to an available agent...
                </div>
              )}
              {mode === "escalated" && (
                <div className="text-sm text-ink/65 bg-muted rounded-xl px-3.5 py-2.5">
                  No agent is available right now — our support team will reach out to you by email shortly.
                </div>
              )}
              {mode === "ended" && (
                <div className="text-sm text-ink/65 bg-muted rounded-xl px-3.5 py-2.5">
                  This conversation has ended. Need more help?{" "}
                  {process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ? (
                    <a
                      href={`https://wa.me/${process.env.NEXT_PUBLIC_WHATSAPP_NUMBER}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-teal font-semibold"
                    >
                      Message us on WhatsApp
                    </a>
                  ) : (
                    "Reach out through the contact page any time."
                  )}
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          )}

          {mode === "live" && (
            <div ref={containerRef} onScroll={handleScroll} className="flex-1 overflow-y-auto p-4 space-y-3">
              {liveMessages.map((m) => (
                <div key={m.id} className={`text-sm rounded-xl px-3.5 py-2.5 max-w-[85%] ${m.senderType === "USER" ? "bg-ink text-white ml-auto" : "bg-teal/10 text-ink"}`}>
                  {m.content}
                </div>
              ))}
              <div ref={bottomRef} />
            </div>
          )}

          {mode === "ai" && turns.filter((t) => t.role === "assistant").length >= 3 && (
            <div className="px-4 pb-2">
              <button onClick={handleRequestAgent} className="flex items-center gap-1.5 text-xs font-semibold text-teal">
                <UserRound size={13} /> Still need help? Talk to a person
              </button>
            </div>
          )}

          <div className="border-t border-line p-3 flex gap-2">
            <input
              value={mode === "live" ? liveInput : input}
              onChange={(e) => (mode === "live" ? setLiveInput(e.target.value) : setInput(e.target.value))}
              onKeyDown={(e) => e.key === "Enter" && (mode === "live" ? handleSendLive() : handleSend())}
              placeholder={mode === "live" ? "Message the agent..." : "Ask a question..."}
              disabled={mode === "waiting" || mode === "escalated" || mode === "collecting-info" || mode === "ended"}
              className="flex-1 border border-line-2 rounded-lg px-3 py-2 text-sm outline-none disabled:opacity-50"
            />
            <button
              onClick={mode === "live" ? handleSendLive : handleSend}
              disabled={loading || mode === "waiting" || mode === "escalated" || mode === "collecting-info" || mode === "ended"}
              className="bg-gold text-ink rounded-lg px-3 disabled:opacity-60"
            >
              <Send size={16} />
            </button>
          </div>
        </div>
      )}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label="Open help"
        className="w-12 h-12 rounded-full bg-ink text-white flex items-center justify-center shadow-lg hover:scale-105 transition-transform"
      >
        <MessageCircleQuestion size={22} />
      </button>
    </div>
  );
}
