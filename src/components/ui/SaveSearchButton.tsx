"use client";
import { useState } from "react";
import { Bookmark } from "lucide-react";

export default function SaveSearchButton({ query, category, label }: { query?: string; category?: string; label: string }) {
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  async function handleSave() {
    setSaving(true);
    setError(false);
    try {
      const res = await fetch("/api/saved-searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, category, label }),
      });
      if (!res.ok) throw new Error();
      setSaved(true);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  if (saved) {
    return <span className="text-xs text-teal font-semibold">Search saved ✓</span>;
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button onClick={handleSave} disabled={saving} className="flex items-center gap-1.5 text-xs font-semibold text-ink/65 hover:text-ink disabled:opacity-50">
        <Bookmark size={13} /> {saving ? "Saving..." : "Save this search"}
      </button>
      {error && <span role="alert" className="text-xs text-coral">Couldn&apos;t save — try again.</span>}
    </span>
  );
}
