"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ContactMessageRow({
  id, name, email, message, createdAt, adminReply, repliedAt, repliedBy,
}: {
  id: string; name: string; email: string; message: string; createdAt: string;
  adminReply: string | null; repliedAt: string | null; repliedBy: string | null;
}) {
  const router = useRouter();
  const [replyDraft, setReplyDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  async function handleSend() {
    if (!replyDraft.trim()) return;
    setSending(true);
    setError("");
    const res = await fetch(`/api/admin/contact-messages/${id}/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reply: replyDraft }),
    });
    setSending(false);
    if (!res.ok) {
      const data = await res.json();
      setError(data.error || "Failed to send.");
      return;
    }
    setReplyDraft("");
    router.refresh();
  }

  return (
    <details className="bg-white border border-line rounded-2xl p-5">
      <summary className="cursor-pointer flex justify-between items-center gap-3">
        <div className="min-w-0">
          <span className="font-semibold text-ink text-sm">{name}</span>
          <span className="text-ink/50 text-xs ml-2">{email}</span>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {!repliedAt && <span className="font-mono text-[10px] font-semibold bg-gold/10 text-gold-deep px-2 py-0.5 rounded-md">Awaiting reply</span>}
          <span className="text-ink/40 text-xs font-mono">{new Date(createdAt).toLocaleString()}</span>
        </div>
      </summary>

      <p className="text-sm text-ink whitespace-pre-wrap mt-3 pt-3 border-t border-line">{message}</p>

      {adminReply && (
        <div className="bg-teal/5 border border-teal/20 rounded-xl p-4 mt-3">
          <p className="text-[11px] font-semibold text-teal uppercase tracking-wide mb-1">
            Your reply {repliedBy && `— ${repliedBy}`} {repliedAt && `· ${new Date(repliedAt).toLocaleString()}`}
          </p>
          <p className="text-sm text-ink/80 whitespace-pre-wrap">{adminReply}</p>
        </div>
      )}

      <div className="mt-3">
        {error && <p className="text-xs text-coral mb-2">{error}</p>}
        <textarea
          value={replyDraft}
          onChange={(e) => setReplyDraft(e.target.value)}
          placeholder={adminReply ? "Send another reply..." : "Write your reply — sent by email to " + email}
          className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm min-h-[80px] mb-2"
        />
        <button
          onClick={handleSend}
          disabled={sending || !replyDraft.trim()}
          className="bg-ink text-white text-xs font-semibold px-4 py-2 rounded-lg disabled:opacity-50"
        >
          {sending ? "Sending..." : "Send reply by email"}
        </button>
      </div>
    </details>
  );
}
