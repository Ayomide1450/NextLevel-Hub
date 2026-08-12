"use client";
import { useState, useEffect } from "react";
import { useSession } from "next-auth/react";
import { MessageCircle, Send, Sparkles } from "lucide-react";
import { renderSimpleMarkdown } from "@/lib/simple-markdown";
import UpgradeModal from "@/components/ui/UpgradeModal";
import { useStickToBottom } from "@/hooks/useStickToBottom";

const chips = ["Which scholarship fits me?", "How do I prepare for interviews?", "What skills should I learn?", "Help me write a personal statement"];

type Message = { role: "user" | "assistant"; content: string };

export default function AiCareerCoachPage() {
  const { data: session } = useSession();
  const firstName = session?.user?.name?.split(" ")[0];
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
      <div className="flex items-center gap-3 mb-5">
        <span className="w-10 h-10 rounded-xl bg-ink flex items-center justify-center flex-shrink-0">
          <Sparkles size={18} className="text-gold" />
        </span>
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-2xl text-ink font-semibold">AI Career Coach</h2>
            <span className="flex items-center gap-1 text-[11px] font-mono text-teal">
              <span className="w-1.5 h-1.5 rounded-full bg-teal animate-pulse" />
              Online
            </span>
          </div>
          <p className="text-ink/65 text-sm mt-0.5">Personalized to your profile — ask anything about your career, applications, or interviews.</p>
        </div>
      </div>

      <div ref={containerRef} onScroll={handleScroll} className="flex-1 overflow-y-auto space-y-4 mb-5">
        {messages.length === 0 && (
          <div className="flex justify-start gap-2.5">
            <span className="w-7 h-7 rounded-full bg-ink flex items-center justify-center flex-shrink-0 mt-1">
              <Sparkles size={13} className="text-gold" />
            </span>
            <div className="max-w-[80%] rounded-2xl rounded-tl-sm px-4 py-3 text-sm bg-white border border-line text-ink">
              Hi{firstName ? ` ${firstName}` : ""} 👋 I&apos;m your career co-pilot. Ask me anything — from which scholarship fits your profile to how to prep for an interview.
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`flex gap-2.5 ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            {m.role === "assistant" && (
              <span className="w-7 h-7 rounded-full bg-ink flex items-center justify-center flex-shrink-0 mt-1">
                <Sparkles size={13} className="text-gold" />
              </span>
            )}
            {m.role === "assistant" ? (
              <div
                className="max-w-[80%] rounded-2xl rounded-tl-sm px-4 py-3 text-sm bg-white border border-line text-ink [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_p]:mb-2 last:[&_p]:mb-0"
                dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(m.content) }}
              />
            ) : (
              <div className="max-w-[80%] rounded-2xl rounded-tr-sm px-4 py-3 text-sm whitespace-pre-wrap bg-ink text-white">
                {m.content}
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="flex justify-start gap-2.5">
            <span className="w-7 h-7 rounded-full bg-ink flex items-center justify-center flex-shrink-0 mt-1">
              <Sparkles size={13} className="text-gold" />
            </span>
            <div className="bg-white border border-line rounded-2xl rounded-tl-sm px-4 py-3 text-sm text-ink/40 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-ink/30 animate-bounce [animation-delay:-0.3s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-ink/30 animate-bounce [animation-delay:-0.15s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-ink/30 animate-bounce" />
            </div>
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
