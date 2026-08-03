"use client";
import { useState, useEffect } from "react";
import { X } from "lucide-react";

type DirectoryAdmin = { id: string; name: string; role: string };

export default function NewDmModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (memberAdminIds: string[]) => Promise<boolean>;
}) {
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
    if (selected.size === 0) return;
    setSaving(true);
    setError("");
    const ok = await onCreate([...selected]);
    if (!ok) setError("Couldn't start the conversation — try again.");
    setSaving(false);
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-sm max-h-[80vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-line px-4 py-3 flex items-center justify-between shrink-0">
          <h4 className="font-semibold text-sm text-ink">New direct message</h4>
          <button onClick={onClose} className="text-ink/50 hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <div className="p-4 space-y-3 overflow-y-auto">
          <div className="border border-line-2 rounded-lg max-h-56 overflow-y-auto">
            {directory.map((a) => (
              <label key={a.id} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted cursor-pointer">
                <input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} />
                {a.name}
              </label>
            ))}
            {directory.length === 0 && <p className="text-xs text-ink/40 px-3 py-2">No other admins found.</p>}
          </div>
          {error && <p className="text-xs text-coral">{error}</p>}
          <button
            onClick={handleCreate}
            disabled={saving || selected.size === 0}
            className="w-full bg-gold text-ink rounded-lg py-2 text-sm font-semibold disabled:opacity-60"
          >
            {saving ? "Starting..." : "Start conversation"}
          </button>
        </div>
      </div>
    </div>
  );
}
