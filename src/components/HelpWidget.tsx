"use client";
import { useState, useRef, useEffect } from "react";
import { MessageCircleQuestion, X, Send } from "lucide-react";

type Turn = { role: "user" | "assistant"; content: string };

export default function HelpWidget() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([
    { role: "assistant", content: "Hi! I can help with common questions about using NextLevel Hub — ask away." },
  ]);
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns, open]);

  async function handleSend() {
    const message = input.trim();
    if (!message || loading) return;
    setInput("");
    const nextTurns: Turn[] = [...turns, { role: "user", content: message }];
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

  return (
    <div className="fixed bottom-6 right-6 z-50">
      {open && (
        <div className="w-80 h-[420px] bg-white border border-line rounded-2xl shadow-xl flex flex-col mb-3 overflow-hidden">
          <div className="bg-ink text-white px-4 py-3 flex items-center justify-between">
            <span className="text-sm font-semibold">Help Assistant</span>
            <button onClick={() => setOpen(false)} aria-label="Close">
              <X size={16} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {turns.map((t, i) => (
              <div
                key={i}
                className={`text-sm rounded-xl px-3.5 py-2.5 max-w-[85%] ${
                  t.role === "user" ? "bg-ink text-white ml-auto" : "bg-muted text-ink"
                }`}
              >
                {t.content}
              </div>
            ))}
            {loading && <div className="text-xs text-ink/40">Typing...</div>}
            <div ref={bottomRef} />
          </div>
          <div className="border-t border-line p-3 flex gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSend()}
              placeholder="Ask a question..."
              className="flex-1 border border-line-2 rounded-lg px-3 py-2 text-sm outline-none"
            />
            <button onClick={handleSend} disabled={loading} className="bg-gold text-ink rounded-lg px-3 disabled:opacity-60">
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
