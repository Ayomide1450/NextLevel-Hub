"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, Trash2, Paperclip } from "lucide-react";
import RichTextEditor from "@/components/ui/RichTextEditor";
import { formatDateTime } from "@/lib/format";

const STATUS_STYLE: Record<string, string> = {
  OPEN: "bg-gold/10 text-gold-deep",
  PENDING: "bg-teal/10 text-teal",
  RESOLVED: "bg-muted text-ink/50",
  ARCHIVED: "bg-muted text-ink/30",
};

const CATEGORY_LABEL: Record<string, string> = {
  GENERAL: "General", ACCOUNT: "Account", BUG: "Bug report", PAYMENT: "Payment", PARTNERSHIP: "Partnership",
};

const STATUS_LABEL: Record<string, string> = {
  OPEN: "Open", PENDING: "Pending", RESOLVED: "Resolved", ARCHIVED: "Archived",
};

export default function ContactMessageRow({
  id, name, email, subject, category, message, status, assignedTo, createdAt, adminReply, repliedAt, repliedBy, attachmentUrl,
}: {
  id: string; name: string; email: string; subject: string; category: string; message: string; status: string;
  assignedTo: string | null; createdAt: string;
  adminReply: string | null; repliedAt: string | null; repliedBy: string | null;
  attachmentUrl: string | null;
}) {
  const router = useRouter();
  const [replyDraft, setReplyDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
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
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Couldn't send this reply — please try again.");
      return;
    }
    setReplyDraft("");
    router.refresh();
  }

  async function updateStatus(newStatus: string) {
    setStatusLoading(true);
    await fetch(`/api/admin/contact-messages/${id}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus }),
    });
    setStatusLoading(false);
    router.refresh();
  }

  async function handleDelete() {
    if (!window.confirm(`Permanently delete this message from ${name}? This can't be undone.`)) return;
    await fetch(`/api/admin/contact-messages/${id}`, { method: "DELETE" });
    router.refresh();
  }

  return (
    <details className="bg-white border border-line rounded-2xl p-5">
      <summary className="cursor-pointer flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-ink text-sm">{subject}</span>
            <span className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded-md ${STATUS_STYLE[status] || "bg-muted text-ink/50"}`}>{STATUS_LABEL[status] || status}</span>
            <span className="font-mono text-[10px] text-ink/40">{CATEGORY_LABEL[category] || category}</span>
          </div>
          <p className="text-xs text-ink/50 mt-0.5">{name} · {email}{assignedTo && ` · assigned to ${assignedTo}`}</p>
        </div>
        <span className="text-ink/40 text-xs font-mono flex-shrink-0">{formatDateTime(createdAt)}</span>
      </summary>

      <p className="text-sm text-ink whitespace-pre-wrap mt-3 pt-3 border-t border-line">{message}</p>
      {attachmentUrl && (
        <a href={attachmentUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 mt-2 text-xs font-semibold text-teal">
          <Paperclip size={13} /> View attachment
        </a>
      )}

      {adminReply && (
        <div className="bg-teal/5 border border-teal/20 rounded-xl p-4 mt-3">
          <p className="text-[11px] font-semibold text-teal uppercase tracking-wide mb-1">
            Your reply {repliedBy && `— ${repliedBy}`} {repliedAt && `· ${formatDateTime(repliedAt)}`}
          </p>
          <div className="text-sm text-ink/80 prose-sm" dangerouslySetInnerHTML={{ __html: adminReply }} />
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 mt-3">
        {["OPEN", "PENDING", "RESOLVED"].map((s) => (
          <button
            key={s}
            onClick={() => updateStatus(s)}
            disabled={statusLoading || status === s}
            className={`text-[10.5px] font-semibold px-2.5 py-1 rounded-md border ${status === s ? "bg-ink text-white border-ink" : "border-line-2 text-ink/65"} disabled:opacity-100`}
          >
            Mark {s.charAt(0) + s.slice(1).toLowerCase()}
          </button>
        ))}
        <button onClick={() => updateStatus("ARCHIVED")} disabled={statusLoading} className="flex items-center gap-1 text-[10.5px] font-semibold px-2.5 py-1 rounded-md border border-line-2 text-ink/65">
          <Archive size={11} /> Archive
        </button>
        <button onClick={handleDelete} className="flex items-center gap-1 text-[10.5px] font-semibold px-2.5 py-1 rounded-md border border-coral/30 text-coral">
          <Trash2 size={11} /> Delete
        </button>
      </div>

      <div className="mt-3">
        {error && <p className="text-xs text-coral mb-2">{error}</p>}
        <div className="mb-2">
          <RichTextEditor value={replyDraft} onChange={setReplyDraft} placeholder={`Write your reply — sent by email to ${email}`} />
        </div>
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
