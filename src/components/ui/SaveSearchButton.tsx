"use client";
import { useState } from "react";
import { Bookmark } from "lucide-react";

export default function SaveSearchButton({ query, category, label }: { query?: string; category?: string; label: string }) {
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    try {
      const res = await fetch("/api/saved-searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, category, label }),
      });
      if (res.ok) setSaved(true);
    } finally {
      setSaving(false);
    }
  }

  if (saved) {
    return <span className="text-xs text-teal font-semibold">Search saved ✓</span>;
  }

  return (
    <button onClick={handleSave} disabled={saving} className="flex items-center gap-1.5 text-xs font-semibold text-ink/65 hover:text-ink disabled:opacity-50">
      <Bookmark size={13} /> {saving ? "Saving..." : "Save this search"}
    </button>
  );
}
