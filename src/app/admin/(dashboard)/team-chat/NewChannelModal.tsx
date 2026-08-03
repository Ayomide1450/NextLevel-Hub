"use client";
import { useState, useEffect } from "react";
import { X } from "lucide-react";

type DirectoryAdmin = { id: string; name: string; role: string };

export default function NewChannelModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (name: string, topic: string, memberAdminIds: string[]) => Promise<boolean>;
}) {
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [directory, setDirectory] = useState<DirectoryAdmin[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/admin/directory")
      .then((res) => res.json())
      .then((data) => setDirectory(data.admins ?? []));
  }, []);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleCreate() {
    if (!name.trim()) return;
    setSaving(true);
    setError("");
    const ok = await onCreate(name.trim(), topic.trim(), [...selected]);
    if (!ok) setError("Couldn't create the channel — check the name and try again.");
    setSaving(false);
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-sm max-h-[80vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-line px-4 py-3 flex items-center justify-between shrink-0">
          <h4 className="font-semibold text-sm text-ink">New channel</h4>
          <button onClick={onClose} className="text-ink/50 hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <div className="p-4 space-y-3 overflow-y-auto">
          <div>
            <label className="text-xs font-semibold text-ink/60 mb-1 block">Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm" placeholder="e.g. Onboarding Revamp" />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink/60 mb-1 block">Topic (optional)</label>
            <input value={topic} onChange={(e) => setTopic(e.target.value)} className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink/60 mb-1 block">Invite members</label>
            <div className="border border-line-2 rounded-lg max-h-40 overflow-y-auto">
              {directory.map((a) => (
                <label key={a.id} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted cursor-pointer">
                  <input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} />
                  {a.name}
                </label>
              ))}
              {directory.length === 0 && <p className="text-xs text-ink/40 px-3 py-2">No other admins found.</p>}
            </div>
          </div>
          {error && <p className="text-xs text-coral">{error}</p>}
          <button
            onClick={handleCreate}
            disabled={saving || !name.trim()}
            className="w-full bg-gold text-ink rounded-lg py-2 text-sm font-semibold disabled:opacity-60"
          >
            {saving ? "Creating..." : "Create channel"}
          </button>
        </div>
      </div>
    </div>
  );
}
