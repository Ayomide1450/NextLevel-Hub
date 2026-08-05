"use client";
import { useState, useEffect } from "react";
import { X } from "lucide-react";

type DirectoryAdmin = { id: string; name: string; role: string };

export default function CreateTaskModal({
  sourceMessage,
  channelId,
  onClose,
  onCreated,
}: {
  sourceMessage?: { id: string; content: string } | null;
  channelId?: string | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState(sourceMessage?.content.slice(0, 100) ?? "");
  const [description, setDescription] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [directory, setDirectory] = useState<DirectoryAdmin[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/admin/directory")
      .then((res) => res.json())
      .then((data) => setDirectory(data.admins ?? []))
      .catch(() => {});
  }, []);

  async function handleCreate() {
    if (!title.trim()) return;
    setSaving(true);
    setError("");
    const res = await fetch("/api/admin/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        description: description.trim() || undefined,
        assignedToId: assignedToId || undefined,
        channelId: channelId || undefined,
        sourceMessageId: sourceMessage?.id,
        dueDate: dueDate || undefined,
      }),
    });
    if (res.ok) {
      onCreated();
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Couldn't create this task — please try again.");
    }
    setSaving(false);
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-sm max-h-[85vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-line px-4 py-3 flex items-center justify-between shrink-0">
          <h4 className="font-semibold text-sm text-ink">New task</h4>
          <button onClick={onClose} className="text-ink/50 hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <div className="p-4 space-y-3 overflow-y-auto">
          <div>
            <label className="text-xs font-semibold text-ink/60 mb-1 block">Title</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink/60 mb-1 block">Description (optional)</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink/60 mb-1 block">Assign to</label>
            <select value={assignedToId} onChange={(e) => setAssignedToId(e.target.value)} className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm">
              <option value="">Unassigned</option>
              {directory.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-ink/60 mb-1 block">Due date (optional)</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm" />
          </div>
          {error && <p className="text-xs text-coral">{error}</p>}
          <button
            onClick={handleCreate}
            disabled={saving || !title.trim()}
            className="w-full bg-gold text-ink rounded-lg py-2 text-sm font-semibold disabled:opacity-60"
          >
            {saving ? "Creating..." : "Create task"}
          </button>
        </div>
      </div>
    </div>
  );
}
