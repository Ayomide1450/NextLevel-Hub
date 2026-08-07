"use client";
import { useState, useEffect } from "react";
import { MessageCircle, Send } from "lucide-react";
import { renderSimpleMarkdown } from "@/lib/simple-markdown";
import UpgradeModal from "@/components/ui/UpgradeModal";
import { useStickToBottom } from "@/hooks/useStickToBottom";

const chips = ["Which scholarship fits me?", "How do I prepare for interviews?", "What skills should I learn?", "Help me write a personal statement"];

type Message = { role: "user" | "assistant"; content: string };

export default function AiCareerCoachPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  // No thread-switching key needed — this page holds a single ongoing conversation.
  const { containerRef, bottomRef, handleScroll, notifyOwnAction, scrollToBottomIfNeeded } = useStickToBottom(undefined);

  useEffect(() => {
    fetch("/api/ai/coach")
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((data) => Array.isArray(data) && setMessages(data))
      .catch(() => setError("Couldn't load your conversation history — check your connection and try refreshing."));
  }, []);

  useEffect(() => {
    scrollToBottomIfNeeded();
  }, [messages, scrollToBottomIfNeeded]);

  async function send(text: string) {
    if (!text.trim() || loading) return;
    setError("");
    notifyOwnAction();
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/ai/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        if (data.limitReached) setShowUpgradeModal(true);
      } else {
        setMessages((prev) => [...prev, { role: "assistant", content: data.reply }]);
      }
    } catch (err) {
      // The user's message above stays in the thread either way (it's what
      // they typed), but without this the request throwing left "Thinking..."
      // on screen forever with the send button disabled and no explanation.
      setError(err instanceof TypeError ? "Your connection dropped before this could finish — check your signal and try again." : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-[760px] mx-auto flex flex-col h-[calc(100vh-140px)]">
      <div className="mb-5">
        <h2 className="font-display text-2xl text-ink font-semibold">AI Career Coach</h2>
        <p className="text-ink/65 text-sm mt-1">Ask anything about your career, applications, or interviews.</p>
      </div>

      <div ref={containerRef} onScroll={handleScroll} className="flex-1 overflow-y-auto space-y-4 mb-5">
        {messages.length === 0 && (
          <div className="flex justify-start">
            <div className="max-w-[80%] rounded-2xl px-4 py-3 text-sm bg-white border border-line text-ink">
              Hi 👋 I&apos;m your career co-pilot. Ask me anything — from which scholarship fits your profile to how to prep for an interview.
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            {m.role === "assistant" ? (
              <div
                className="max-w-[80%] rounded-2xl px-4 py-3 text-sm bg-white border border-line text-ink [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_p]:mb-2 last:[&_p]:mb-0"
                dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(m.content) }}
              />
            ) : (
              <div className="max-w-[80%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap bg-ink text-white">
                {m.content}
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="bg-white border border-line rounded-2xl px-4 py-3 text-sm text-ink/40">Thinking...</div>
          </div>
        )}
        {error && <div className="text-coral text-xs text-center">{error}</div>}
        <div ref={bottomRef} />
      </div>

      <div className="flex flex-wrap gap-2 mb-3">
        {chips.map((c) => (
          <button key={c} onClick={() => send(c)} className="text-xs px-3 py-1.5 rounded-full bg-white border border-line text-ink/65 hover:border-ink hover:text-ink">
            {c}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="flex gap-2 items-center bg-white border-[1.5px] border-line rounded-xl px-4 py-3"
      >
        <MessageCircle size={18} className="text-ink/40" />
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask anything about your career..."
          className="flex-1 border-none outline-none bg-transparent text-sm"
        />
        <button type="submit" disabled={loading} aria-label="Send" className="w-8 h-8 rounded-lg bg-gold flex items-center justify-center flex-shrink-0 disabled:opacity-60">
          <Send size={14} className="text-ink" />
        </button>
      </form>

      <UpgradeModal
        open={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        reason="You've used today's free AI Coach messages. Upgrade for unlimited coaching, resume analyses, and cover letters."
      />
    </div>
  );
}
