"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { useSession } from "next-auth/react";
import { X, Paperclip, Send } from "lucide-react";
import { hasAdminRank, type AdminRole } from "@/lib/admin-roles";
import type { AdminTask, AdminTaskStatus, ChannelAttachment } from "../types";

const STATUS_LABEL: Record<AdminTaskStatus, string> = {
  TODO: "To Do",
  IN_PROGRESS: "In Progress",
  WAITING_REVIEW: "Waiting Review",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

type Comment = { id: string; authorId: string; authorName: string; content: string; createdAt: string };

export default function TaskDetailPanel({
  task,
  onClose,
  onChanged,
}: {
  task: AdminTask;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { data: session } = useSession();
  const selfId = session?.user?.id;
  const role = session?.user?.role as AdminRole | undefined;
  const isManager = hasAdminRank(role, "MANAGER");
  const isAssignee = task.assignedToId === selfId;
  const canChangeStatus = isManager || isAssignee;

  const [comments, setComments] = useState<Comment[]>([]);
  const [attachments, setAttachments] = useState<ChannelAttachment[]>([]);
  const [commentInput, setCommentInput] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const [commentsRes, attachmentsRes] = await Promise.all([
      fetch(`/api/admin/tasks/${task.id}/comments`),
      fetch(`/api/admin/tasks/${task.id}/attachments`),
    ]);
    if (commentsRes.ok) setComments((await commentsRes.json()).comments ?? []);
    if (attachmentsRes.ok) setAttachments((await attachmentsRes.json()).attachments ?? []);
  }, [task.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function changeStatus(status: AdminTaskStatus) {
    await fetch(`/api/admin/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    onChanged();
  }

  async function sendComment() {
    const content = commentInput.trim();
    if (!content) return;
    setCommentInput("");
    await fetch(`/api/admin/tasks/${task.id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
    load();
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const formData = new FormData();
    formData.append("file", file);
    await fetch(`/api/admin/tasks/${task.id}/attachments`, { method: "POST", body: formData });
    load();
  }

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-md bg-white border-l border-line shadow-xl z-40 flex flex-col">
      <div className="border-b border-line px-4 py-3 flex items-center justify-between shrink-0">
        <h4 className="font-semibold text-sm text-ink truncate">{task.title}</h4>
        <button onClick={onClose} className="text-ink/50 hover:text-ink shrink-0">
          <X size={18} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {task.description && <p className="text-sm text-ink/75 whitespace-pre-wrap">{task.description}</p>}

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div>
            <p className="text-ink/40 mb-0.5">Assigned to</p>
            <p className="text-ink font-medium">{task.assignedToName ?? "Unassigned"}</p>
          </div>
          <div>
            <p className="text-ink/40 mb-0.5">Due</p>
            <p className="text-ink font-medium">{task.dueDate ? new Date(task.dueDate).toLocaleDateString() : "No due date"}</p>
          </div>
          <div>
            <p className="text-ink/40 mb-0.5">Created by</p>
            <p className="text-ink font-medium">{task.createdByName}</p>
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold text-ink/60 mb-1.5">Status</p>
          <select
            value={task.status}
            onChange={(e) => changeStatus(e.target.value as AdminTaskStatus)}
            disabled={!canChangeStatus}
            className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm disabled:opacity-60"
          >
            {(Object.keys(STATUS_LABEL) as AdminTaskStatus[]).map((s) => (
              <option key={s} value={s}>{STATUS_LABEL[s]}</option>
            ))}
          </select>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-xs font-semibold text-ink/60">Attachments</p>
            <input type="file" ref={fileInputRef} onChange={handleFileSelected} className="hidden" />
            <button onClick={() => fileInputRef.current?.click()} className="text-ink/50 hover:text-ink">
              <Paperclip size={15} />
            </button>
          </div>
          {attachments.length === 0 && <p className="text-xs text-ink/35">No attachments.</p>}
          {attachments.map((a) => (
            <a key={a.id} href={a.signedUrl ?? "#"} target="_blank" rel="noopener noreferrer" className="block text-xs text-teal truncate">
              {a.filename}
            </a>
          ))}
        </div>

        <div>
          <p className="text-xs font-semibold text-ink/60 mb-1.5">Comments</p>
          <div className="space-y-2">
            {comments.map((c) => (
              <div key={c.id} className="text-xs">
                <span className="font-semibold text-ink/70">{c.authorName}: </span>
                <span className="text-ink/75">{c.content}</span>
              </div>
            ))}
            {comments.length === 0 && <p className="text-xs text-ink/35">No comments yet.</p>}
          </div>
        </div>
      </div>
      <div className="border-t border-line p-3 flex gap-2 shrink-0">
        <input
          value={commentInput}
          onChange={(e) => setCommentInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && sendComment()}
          placeholder="Add a comment..."
          className="flex-1 border border-line-2 rounded-lg px-3 py-2 text-sm"
        />
        <button onClick={sendComment} disabled={!commentInput.trim()} className="bg-gold text-ink rounded-lg px-3 disabled:opacity-60 flex items-center">
          <Send size={15} />
        </button>
      </div>
    </div>
  );
}
